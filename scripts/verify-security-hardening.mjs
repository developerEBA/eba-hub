import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { deflateRawSync } from "node:zlib";
import test from "node:test";
import {
  approvalUploadMimeTypes,
  clientAssetMimeTypes,
  connectVoiceMimeTypes,
  readBoundedFormData,
  validateUploadContent,
} from "../src/lib/upload-validation.mjs";

function file(type, bytes) {
  const blob = new Blob([bytes], { type });
  return Object.assign(blob, { name: "upload" });
}

function makeDocx() {
  let cursor = 0;
  const entries = [
    ["[Content_Types].xml", "<Types><Override ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml\"/></Types>"],
    ["word/document.xml", "<w:document xmlns:w=\"urn:word\"><w:body/></w:document>"],
  ].map(([name, content]) => {
    const filename = Buffer.from(name);
    const plain = Buffer.from(content);
    const compressed = deflateRawSync(plain);
    const local = Buffer.alloc(30 + filename.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(plain.length, 22);
    local.writeUInt16LE(filename.length, 26);
    filename.copy(local, 30);
    const central = Buffer.alloc(46 + filename.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(8, 10);
    central.writeUInt32LE(compressed.length, 20);
    central.writeUInt32LE(plain.length, 24);
    central.writeUInt16LE(filename.length, 28);
    central.writeUInt32LE(cursor, 42);
    filename.copy(central, 46);
    cursor += local.length + compressed.length;
    return { local, compressed, central };
  });
  const locals = Buffer.concat(entries.map(({ local, compressed }) => Buffer.concat([local, compressed])));
  const central = Buffer.concat(entries.map(({ central: entry }) => entry));
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(central.length, 12);
  end.writeUInt32LE(locals.length, 16);
  return Buffer.concat([locals, central, end]);
}

test("server upload validation accepts supported formats and rejects spoofed content", async () => {
  const valid = [
    ["image/png", Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), clientAssetMimeTypes],
    ["image/jpeg", Buffer.from([255, 216, 255, 0]), approvalUploadMimeTypes],
    ["image/webp", Buffer.from("RIFFxxxxWEBP"), clientAssetMimeTypes],
    ["application/pdf", Buffer.from("%PDF-1.7\n"), approvalUploadMimeTypes],
    ["text/plain", Buffer.from("request details\n", "utf8"), approvalUploadMimeTypes],
    ["application/msword", Buffer.from([208, 207, 17, 224, 161, 177, 26, 225]), approvalUploadMimeTypes],
    ["application/vnd.openxmlformats-officedocument.wordprocessingml.document", makeDocx(), approvalUploadMimeTypes],
    ["audio/webm", Buffer.from([26, 69, 223, 163, 1]), connectVoiceMimeTypes],
    ["audio/webm;codecs=opus", Buffer.from([26, 69, 223, 163, 1]), connectVoiceMimeTypes],
    ["audio/ogg", Buffer.from("OggSxxxx"), connectVoiceMimeTypes],
    ["audio/mp4", Buffer.from("0000ftypisom"), connectVoiceMimeTypes],
  ];
  for (const [mime, bytes, allowed] of valid) assert.equal(await validateUploadContent(file(mime, bytes), allowed, 1_000_000), true, mime);
  assert.equal(await validateUploadContent(file("image/png", Buffer.from("<svg/>")), clientAssetMimeTypes, 1000), false);
  assert.equal(await validateUploadContent(file("application/pdf", Buffer.from("not a pdf")), approvalUploadMimeTypes, 1000), false);
  assert.equal(await validateUploadContent(file("audio/ogg", Buffer.from("OggS")), connectVoiceMimeTypes, 3), false);
});

test("multipart reads enforce the actual streamed byte cap", async () => {
  const form = new FormData();
  form.set("title", "test request");
  const accepted = await readBoundedFormData(new Request("http://localhost/upload", { method: "POST", body: form }), 16_384);
  assert.equal(accepted.ok, true);
  if (accepted.ok) assert.equal(accepted.form.get("title"), "test request");
  const oversized = new Request("http://localhost/upload", {
    method: "POST",
    headers: { "content-type": "multipart/form-data; boundary=hardening", "content-length": "100" },
    body: "x".repeat(100),
  });
  assert.deepEqual(await readBoundedFormData(oversized, 50), { ok: false, reason: "too_large" });
});

test("related upload routes validate files before storage and allow the client file size", async () => {
  const paths = [
    "../src/app/dashboard/requests/api/route.ts",
    "../src/app/dashboard/approvals/api/route.ts",
    "../src/app/account/profile/photo/route.ts",
    "../src/app/dashboard/clients/actions.ts",
    "../src/app/dashboard/connect/actions.ts",
    "../next.config.ts",
  ];
  const [request, approval, profile, clients, connect, config] = await Promise.all(paths.map(path => readFile(new URL(path, import.meta.url), "utf8")));
  for (const route of [request, approval]) {
    assert.match(route, /readBoundedFormData\(request, maxRequestBytes\)/);
    assert.match(route, /validateApprovalAttachments\(files\)/);
    assert.ok(route.indexOf("validateApprovalAttachments(files)") < route.indexOf("persistApprovalSubmission({"));
    assert.match(route, /contentType:\s*file\.type/);
  }
  assert.match(profile, /readBoundedFormData\(request, maxPhotoBytes/);
  assert.match(profile, /matchesImageSignature\(bytes, file\.type\)/);
  assert.match(clients, /validateUploadContent\(file, clientAssetMimeTypes, 10_000_000\)/);
  assert.match(connect, /validateUploadContent\(audio, connectVoiceMimeTypes, maxAudioBytes\)/);
  assert.ok(connect.indexOf("validateUploadContent(audio") < connect.indexOf("files.upload(audioPath"));
  assert.match(config, /serverActions:\s*\{\s*bodySizeLimit:\s*"11mb"/);
});
