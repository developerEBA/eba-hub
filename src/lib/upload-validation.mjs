import { Buffer } from "node:buffer";
import { inflateRawSync } from "node:zlib";

export const approvalUploadMimeTypes = Object.freeze([
  "image/png",
  "image/jpeg",
  "image/webp",
  "application/pdf",
  "text/plain",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
]);

export const clientAssetMimeTypes = Object.freeze([
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
]);

export const connectVoiceMimeTypes = Object.freeze([
  "audio/webm",
  "audio/ogg",
  "audio/mp4",
]);

const utf8 = new TextDecoder("utf-8", { fatal: true });

function startsWith(bytes, expected, offset = 0) {
  return expected.every((value, index) => bytes[offset + index] === value);
}

function ascii(bytes, offset, length) {
  return String.fromCharCode(...bytes.subarray(offset, offset + length));
}

function validDocx(bytes) {
  if (bytes.length < 22) return false;

  const minimumEndRecord = Math.max(0, bytes.length - 22 - 0xffff);
  let endRecord = -1;
  for (let offset = bytes.length - 22; offset >= minimumEndRecord; offset -= 1) {
    if (bytes.readUInt32LE(offset) === 0x06054b50) {
      endRecord = offset;
      break;
    }
  }
  if (endRecord < 0) return false;

  const diskNumber = bytes.readUInt16LE(endRecord + 4);
  const centralDisk = bytes.readUInt16LE(endRecord + 6);
  const entriesOnDisk = bytes.readUInt16LE(endRecord + 8);
  const entryCount = bytes.readUInt16LE(endRecord + 10);
  let offset = bytes.readUInt32LE(endRecord + 16);
  const centralSize = bytes.readUInt32LE(endRecord + 12);
  if (diskNumber !== 0 || centralDisk !== 0 || entriesOnDisk !== entryCount || entryCount > 5000) return false;
  if (offset + centralSize > endRecord) return false;

  const requiredEntries = new Set(["[Content_Types].xml", "word/document.xml"]);
  for (let index = 0; index < entryCount; index += 1) {
    if (offset + 46 > bytes.length || bytes.readUInt32LE(offset) !== 0x02014b50) return false;
    const flags = bytes.readUInt16LE(offset + 8);
    const method = bytes.readUInt16LE(offset + 10);
    const compressedSize = bytes.readUInt32LE(offset + 20);
    const uncompressedSize = bytes.readUInt32LE(offset + 24);
    const nameLength = bytes.readUInt16LE(offset + 28);
    const extraLength = bytes.readUInt16LE(offset + 30);
    const commentLength = bytes.readUInt16LE(offset + 32);
    const localHeaderOffset = bytes.readUInt32LE(offset + 42);
    const nextOffset = offset + 46 + nameLength + extraLength + commentLength;
    if (nextOffset > bytes.length || (flags & 1) !== 0 || ![0, 8].includes(method)) return false;

    let name;
    try {
      name = utf8.decode(bytes.subarray(offset + 46, offset + 46 + nameLength));
    } catch {
      return false;
    }
    if (name.startsWith("/") || name.split("/").includes("..")) return false;

    if (requiredEntries.has(name)) {
      if (uncompressedSize > 15_000_000 || localHeaderOffset + 30 > bytes.length
        || bytes.readUInt32LE(localHeaderOffset) !== 0x04034b50) return false;
      const localNameLength = bytes.readUInt16LE(localHeaderOffset + 26);
      const localExtraLength = bytes.readUInt16LE(localHeaderOffset + 28);
      const dataStart = localHeaderOffset + 30 + localNameLength + localExtraLength;
      const dataEnd = dataStart + compressedSize;
      if (dataEnd > bytes.length) return false;
      try {
        const contents = method === 0
          ? bytes.subarray(dataStart, dataEnd)
          : inflateRawSync(bytes.subarray(dataStart, dataEnd), { maxOutputLength: 15_000_000 });
        if (contents.length !== uncompressedSize) return false;
        const xml = utf8.decode(contents);
        if (name === "[Content_Types].xml" && (!xml.includes("<Types") || !xml.includes("wordprocessingml.document.main+xml"))) return false;
        if (name === "word/document.xml" && !/<(?:[\w.-]+:)?document(?:\s|>)/.test(xml)) return false;
      } catch {
        return false;
      }
      requiredEntries.delete(name);
    }
    offset = nextOffset;
  }

  return requiredEntries.size === 0;
}

function validContent(bytes, mimeType) {
  if (mimeType === "image/png") return startsWith(bytes, [137, 80, 78, 71, 13, 10, 26, 10]);
  if (mimeType === "image/jpeg") return startsWith(bytes, [255, 216, 255]);
  if (mimeType === "image/webp") return ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 4) === "WEBP";
  if (mimeType === "application/pdf") return ascii(bytes, 0, 5) === "%PDF-";
  if (mimeType === "text/plain") {
    if (bytes.includes(0)) return false;
    try { utf8.decode(bytes); return true; } catch { return false; }
  }
  if (mimeType === "application/msword") return startsWith(bytes, [208, 207, 17, 224, 161, 177, 26, 225]);
  if (mimeType === "application/vnd.openxmlformats-officedocument.wordprocessingml.document") return validDocx(bytes);
  if (mimeType === "audio/webm") return startsWith(bytes, [26, 69, 223, 163]);
  if (mimeType === "audio/ogg") return ascii(bytes, 0, 4) === "OggS";
  if (mimeType === "audio/mp4") return ascii(bytes, 4, 4) === "ftyp";
  return false;
}

/** @param {{ type: string, size: number, arrayBuffer: () => Promise<ArrayBuffer> }} file */
export async function validateUploadContent(file, allowedMimeTypes, maxBytes) {
  const mimeType = typeof file?.type === "string" ? file.type.split(";", 1)[0].trim().toLowerCase() : "";
  if (!file || !allowedMimeTypes.includes(mimeType) || !Number.isSafeInteger(file.size) || file.size < 1 || file.size > maxBytes) return false;
  try {
    const bytes = Buffer.from(await file.arrayBuffer());
    return bytes.length === file.size && validContent(bytes, mimeType);
  } catch {
    return false;
  }
}

/** @returns {Promise<{ok: true, form: FormData} | {ok: false, reason: "too_large" | "invalid"}>} */
export async function readBoundedFormData(request, maxBytes) {
  const contentType = request.headers.get("content-type") ?? "";
  if (!/^multipart\/form-data\s*;\s*boundary=/i.test(contentType)) return { ok: false, reason: "invalid" };

  const contentLength = request.headers.get("content-length");
  if (contentLength !== null) {
    if (!/^\d+$/.test(contentLength)) return { ok: false, reason: "invalid" };
    if (Number(contentLength) > maxBytes) return { ok: false, reason: "too_large" };
  }

  const reader = request.body?.getReader();
  if (!reader) return { ok: false, reason: "invalid" };
  const chunks = [];
  let received = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      received += value.byteLength;
      if (received > maxBytes) {
        await reader.cancel();
        return { ok: false, reason: "too_large" };
      }
      chunks.push(Buffer.from(value));
    }
    const form = await new Response(Buffer.concat(chunks), { headers: { "Content-Type": contentType } }).formData();
    return { ok: true, form };
  } catch {
    return { ok: false, reason: "invalid" };
  } finally {
    reader.releaseLock();
  }
}
