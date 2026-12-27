import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { deflateRawSync } from "node:zlib";
import { validateApprovalAttachments } from "../src/app/dashboard/approvals/attachment-validation.ts";
import { fingerprintApprovalAttachments } from "../src/app/dashboard/approvals/submission-idempotency.ts";

const legacyDoc = "0M8R4KGxGuEAAAAAAAAAAAAAAAAAAAAAPgADAP7/CQAGAAAAAAAAAAAAAAABAAAAAQAAAAAAAAAAAAAAAAAAAAAAAAD+////AAAAAAAAAAD////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////9/////v///////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////1IAbwBvAHQAIABFAG4AdAByAHkAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWAAUAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAVwBvAHIAZABEAG8AYwB1AG0AZQBuAHQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABoAAgAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAxAFQAYQBiAGwAZQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAADgACAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
const file = (name, data, type = "") => new File([data], name, { type });
const image = async (name) => new Uint8Array(await readFile(new URL(`../public/images/${name}`, import.meta.url)));

function docxFixture({ macro = false } = {}) {
  const source = [
    ["[Content_Types].xml", '<Types><Override ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'],
    ["_rels/.rels", "<Relationships/>"],
    ["word/document.xml", "<w:document xmlns:w=\"urn:word\"><w:body/></w:document>"],
    ...(macro ? [["word/vbaProject.bin", "macro"]] : []),
  ];
  let localOffset = 0;
  const entries = source.map(([name, content]) => {
    const nameBytes = Buffer.from(name);
    const plain = Buffer.from(content);
    const compressed = deflateRawSync(plain);
    const local = Buffer.alloc(30 + nameBytes.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(plain.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    nameBytes.copy(local, 30);
    const central = Buffer.alloc(46 + nameBytes.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(8, 10);
    central.writeUInt32LE(compressed.length, 20);
    central.writeUInt32LE(plain.length, 24);
    central.writeUInt16LE(nameBytes.length, 28);
    central.writeUInt32LE(localOffset, 42);
    nameBytes.copy(central, 46);
    localOffset += local.length + compressed.length;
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

test("accepts supported image content and preserves fingerprints after MIME normalization", async () => {
  const files = [
    file("photo.png", await image("eba-hub-wordmark.png"), "image/png"),
    file("photo.jpg", await image("emerald-glass-horizon.jpg"), "image/jpeg"),
    file("photo.webp", await image("eba-hub-wordmark.webp"), "image/webp"),
  ];
  const accepted = await validateApprovalAttachments(files);
  assert.ok(accepted);
  assert.deepEqual(accepted.map((entry) => entry.type), ["image/png", "image/jpeg", "image/webp"]);
  assert.deepEqual(await fingerprintApprovalAttachments(accepted), await fingerprintApprovalAttachments(files));
});

test("accepts validated PDF, UTF-8 text, DOCX and legacy DOC containers", async () => {
  const files = [
    file("support.pdf", "%PDF-1.7\n1 0 obj\nendobj\n%%EOF\n", "application/pdf"),
    file("notes.txt", "A valid UTF-8 note\n"),
    file("leave.docx", docxFixture(), "application/zip"),
    file("legacy.doc", Buffer.from(legacyDoc, "base64"), "application/x-ole-storage"),
  ];
  const accepted = await validateApprovalAttachments(files);
  assert.ok(accepted);
  assert.deepEqual(accepted.map((entry) => entry.type), [
    "application/pdf", "text/plain", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "application/msword",
  ]);
});

test("rejects MIME and extension mismatches, malformed content, macro documents and size violations", async () => {
  const jpg = await image("emerald-glass-horizon.jpg");
  const png = await image("eba-hub-wordmark.png");
  assert.equal(await validateApprovalAttachments([file("fake.png", jpg, "image/png")]), null);
  assert.equal(await validateApprovalAttachments([file("file.jpg", jpg, "image/png")]), null);
  assert.equal(await validateApprovalAttachments([file("evil.docx", png, "application/vnd.openxmlformats-officedocument.wordprocessingml.document")]), null);
  assert.equal(await validateApprovalAttachments([file("macro.docx", docxFixture({ macro: true }))]), null);
  assert.equal(await validateApprovalAttachments([file("image.svg", "<svg/>", "image/svg+xml")]), null);
  assert.equal(await validateApprovalAttachments([file("bad.txt", Buffer.from([0, 1, 255]))]), null);
  assert.equal(await validateApprovalAttachments([file("truncated.png", png.subarray(0, 20), "image/png")]), null);
  assert.equal(await validateApprovalAttachments([file("oversize.txt", new Uint8Array(10 * 1024 * 1024 + 1), "text/plain")]), null);
  assert.equal(await validateApprovalAttachments([file("empty.txt", "")]), null);
});

test("normalizes generic MIME only after validating file content and keeps retry identity stable", async () => {
  const original = file("document.pdf", "%PDF-1.5\nfixture\n%%EOF", "application/octet-stream");
  const accepted = await validateApprovalAttachments([original]);
  assert.ok(accepted);
  assert.equal(accepted[0].type, "application/pdf");
  assert.equal(accepted[0].name, original.name);
  assert.deepEqual(await fingerprintApprovalAttachments(accepted), await fingerprintApprovalAttachments([original]));
});

test("Employee Requests and HOD Approvals validate before persistence and upload normalized MIME", async () => {
  const [employee, hod] = await Promise.all([
    readFile(new URL("../src/app/dashboard/requests/api/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../src/app/dashboard/approvals/api/route.ts", import.meta.url), "utf8"),
  ]);
  for (const [source, accessCall] of [[employee, "requireEmployeeDashboardAccess"], [hod, "requireHodDashboardAccess"]]) {
    assert.match(source, new RegExp(`${accessCall}\\(\\)`));
    assert.match(source, /const validatedFiles = await validateApprovalAttachments\(files\)/);
    assert.ok(source.indexOf("validateApprovalAttachments(files)") < source.indexOf("persistApprovalSubmission({"));
    assert.match(source, /files:\s*validatedFiles/);
    assert.match(source, /contentType:\s*file\.type/);
    assert.match(source, /remove:\s*async paths/);
    assert.match(source, /fingerprintApprovalAttachments\(validatedFiles\)/);
    assert.match(source, /sameApprovalSubmission\(prior\.data, submission\)/);
  }
  assert.match(employee, /\.eq\("requester_id", user\.id\)/);
  assert.match(employee, /assignments\?\.some\(row => row\.department === department\)/);
  assert.match(hod, /departments\.includes\(department\)/);
});
