import { inflateRawSync } from "node:zlib";

export const approvalAttachmentMimeTypes = [
  "image/png", "image/jpeg", "image/webp", "application/pdf", "text/plain",
  "application/msword", "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
] as const;

const typeByExtension: Record<string, typeof approvalAttachmentMimeTypes[number]> = {
  png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp",
  pdf: "application/pdf", txt: "text/plain", doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};
const maxFileBytes = 10 * 1024 * 1024;
const maxPixels = 40_000_000;

function reasonableDimensions(width: number, height: number) {
  return width > 0 && height > 0 && width <= 16000 && height <= 16000 && width * height <= maxPixels;
}

function png(bytes: Buffer) {
  if (bytes.length < 45 || !bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return false;
  if (bytes.readUInt32BE(8) !== 13 || bytes.toString("ascii", 12, 16) !== "IHDR") return false;
  if (!reasonableDimensions(bytes.readUInt32BE(16), bytes.readUInt32BE(20))) return false;
  let offset = 8;
  let hasData = false;
  while (offset + 12 <= bytes.length) {
    const size = bytes.readUInt32BE(offset);
    const kind = bytes.toString("ascii", offset + 4, offset + 8);
    const end = offset + 12 + size;
    if (end > bytes.length || end <= offset) return false;
    if (kind === "IDAT" && size > 0) hasData = true;
    if (kind === "IEND") return size === 0 && hasData && end === bytes.length;
    offset = end;
  }
  return false;
}

function jpeg(bytes: Buffer) {
  if (bytes.length < 12 || bytes[0] !== 255 || bytes[1] !== 216 || bytes.at(-2) !== 255 || bytes.at(-1) !== 217) return false;
  let offset = 2;
  let dimensions = false;
  while (offset + 4 <= bytes.length) {
    if (bytes[offset++] !== 255) return false;
    while (offset < bytes.length && bytes[offset] === 255) offset += 1;
    const marker = bytes[offset++];
    if (marker === 0xda) return dimensions && offset + 2 <= bytes.length;
    if (marker === 0xd9 || marker === 0 || offset + 2 > bytes.length) return false;
    if (marker >= 0xd0 && marker <= 0xd7) continue;
    const length = bytes.readUInt16BE(offset);
    if (length < 2 || offset + length > bytes.length) return false;
    if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker)) {
      if (length < 8 || !reasonableDimensions(bytes.readUInt16BE(offset + 5), bytes.readUInt16BE(offset + 3))) return false;
      dimensions = true;
    }
    offset += length;
  }
  return false;
}

function webp(bytes: Buffer) {
  if (bytes.length < 20 || bytes.toString("ascii", 0, 4) !== "RIFF" || bytes.toString("ascii", 8, 12) !== "WEBP" || bytes.readUInt32LE(4) + 8 !== bytes.length) return false;
  let offset = 12;
  let hasImage = false;
  let extended = false;
  while (offset + 8 <= bytes.length) {
    const kind = bytes.toString("ascii", offset, offset + 4);
    const size = bytes.readUInt32LE(offset + 4);
    const start = offset + 8;
    const end = start + size;
    if (end > bytes.length) return false;
    if (kind === "VP8X") {
      if (size !== 10 || !reasonableDimensions(bytes.readUIntLE(start + 4, 3) + 1, bytes.readUIntLE(start + 7, 3) + 1)) return false;
      extended = true;
    } else if (kind === "VP8 ") {
      if (size < 10 || bytes[start + 3] !== 0x9d || bytes[start + 4] !== 0x01 || bytes[start + 5] !== 0x2a ||
        !reasonableDimensions(bytes.readUInt16LE(start + 6) & 0x3fff, bytes.readUInt16LE(start + 8) & 0x3fff)) return false;
      hasImage = true;
    } else if (kind === "VP8L") {
      if (size < 5 || bytes[start] !== 0x2f) return false;
      const bits = bytes.readUInt32LE(start + 1);
      if (!reasonableDimensions((bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1)) return false;
      hasImage = true;
    } else if (kind === "ANMF" && extended && size > 16) {
      if (!reasonableDimensions(bytes.readUIntLE(start + 6, 3) + 1, bytes.readUIntLE(start + 9, 3) + 1)) return false;
      hasImage = true;
    }
    offset = end + (size & 1);
  }
  return hasImage && offset === bytes.length;
}

function pdf(bytes: Buffer) {
  return bytes.length >= 16 && /^%PDF-[12]\.\d/.test(bytes.toString("ascii", 0, 8)) &&
    /%%EOF[\x00\x09\x0a\x0c\x0d\x20]*$/.test(bytes.subarray(Math.max(0, bytes.length - 2048)).toString("latin1"));
}

function plainText(bytes: Buffer) {
  try {
    return !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    return false;
  }
}

// Inspect bounded ZIP metadata, decompress only [Content_Types].xml, and reject macro-enabled packages.
function docx(bytes: Buffer) {
  if (bytes.length < 22 || bytes.readUInt32LE(0) !== 0x04034b50) return false;
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i -= 1) {
    if (bytes.readUInt32LE(i) === 0x06054b50 && i + 22 + bytes.readUInt16LE(i + 20) === bytes.length) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0 || bytes.readUInt16LE(eocd + 4) !== 0 || bytes.readUInt16LE(eocd + 6) !== 0) return false;
  const entries = bytes.readUInt16LE(eocd + 10);
  const directorySize = bytes.readUInt32LE(eocd + 12);
  const directoryStart = bytes.readUInt32LE(eocd + 16);
  if (!entries || entries > 2000 || bytes.readUInt16LE(eocd + 8) !== entries || directoryStart + directorySize !== eocd) return false;
  const names = new Set<string>();
  let offset = directoryStart;
  let totalSize = 0;
  let xml: Buffer | undefined;
  for (let i = 0; i < entries; i += 1) {
    if (offset + 46 > eocd || bytes.readUInt32LE(offset) !== 0x02014b50) return false;
    const flags = bytes.readUInt16LE(offset + 8);
    const method = bytes.readUInt16LE(offset + 10);
    const compressed = bytes.readUInt32LE(offset + 20);
    const uncompressed = bytes.readUInt32LE(offset + 24);
    const nameLength = bytes.readUInt16LE(offset + 28);
    const extraLength = bytes.readUInt16LE(offset + 30);
    const commentLength = bytes.readUInt16LE(offset + 32);
    const local = bytes.readUInt32LE(offset + 42);
    const end = offset + 46 + nameLength + extraLength + commentLength;
    if (end > eocd || nameLength > 1024 || (flags & 1) !== 0 || ![0, 8].includes(method) || bytes.readUInt16LE(offset + 34) !== 0 || local + 30 > directoryStart) return false;
    const name = bytes.toString("utf8", offset + 46, offset + 46 + nameLength);
    const lower = name.toLowerCase();
    if (!name || name.includes("\\") || name.includes("\0") || name.startsWith("/") || name.includes(":") || name.split("/").includes("..") ||
      names.has(lower) || /vbaproject\.bin$|vbadata\.xml$/.test(lower)) return false;
    names.add(lower);
    totalSize += uncompressed;
    if (totalSize > 100 * 1024 * 1024 || uncompressed > 50 * 1024 * 1024 || bytes.readUInt32LE(local) !== 0x04034b50 ||
      bytes.readUInt16LE(local + 8) !== method || (bytes.readUInt16LE(local + 6) & 1) !== 0) return false;
    const localNameLength = bytes.readUInt16LE(local + 26);
    const localExtra = bytes.readUInt16LE(local + 28);
    const dataStart = local + 30 + localNameLength + localExtra;
    if (dataStart + compressed > directoryStart || bytes.toString("utf8", local + 30, local + 30 + localNameLength) !== name) return false;
    if (lower === "[content_types].xml") {
      if (uncompressed > 262144 || compressed > 262144 || !uncompressed) return false;
      try {
        xml = method === 0 ? bytes.subarray(dataStart, dataStart + compressed) : inflateRawSync(bytes.subarray(dataStart, dataStart + compressed), { maxOutputLength: 262144 });
      } catch {
        return false;
      }
      if (xml.length !== uncompressed) return false;
    }
    offset = end;
  }
  return offset === eocd && names.has("word/document.xml") && names.has("_rels/.rels") && !!xml &&
    /application\/vnd\.openxmlformats-officedocument\.wordprocessingml\.document\.main\+xml/.test(xml.toString("utf8")) &&
    !/macroenabled|vbaproject/i.test(xml.toString("utf8"));
}

// Distinguish legacy Word OLE compound documents from arbitrary compound files.
// FAT/directory traversal is bounded by the uploaded file and rejects cycles.
function doc(bytes: Buffer) {
  if (bytes.length < 1024 || !bytes.subarray(0, 8).equals(Buffer.from([208, 207, 17, 224, 161, 177, 26, 225]))) return false;
  const version = bytes.readUInt16LE(26);
  const shift = bytes.readUInt16LE(30);
  if (bytes.readUInt16LE(28) !== 0xfffe || !(version === 3 && shift === 9 || version === 4 && shift === 12)) return false;
  const sectorSize = 1 << shift;
  const total = bytes.length / sectorSize - 1;
  if (!Number.isInteger(total) || total < 1) return false;
  const countFat = bytes.readUInt32LE(44);
  const firstDirectory = bytes.readUInt32LE(48);
  const firstDif = bytes.readUInt32LE(68);
  const countDif = bytes.readUInt32LE(72);
  if (countFat < 1 || countFat > total || countDif > total) return false;
  const sector = (id: number) => id < total ? bytes.subarray((id + 1) * sectorSize, (id + 2) * sectorSize) : null;
  const END = 0xfffffffe;
  const FREE = 0xffffffff;
  const fatIds: number[] = [];
  for (let i = 0; i < 109; i += 1) {
    const id = bytes.readUInt32LE(76 + i * 4);
    if (id !== FREE) fatIds.push(id);
  }
  let dif = firstDif;
  const difSeen = new Set<number>();
  for (let n = 0; n < countDif; n += 1) {
    const part = sector(dif);
    if (!part || difSeen.has(dif)) return false;
    difSeen.add(dif);
    for (let i = 0; i < sectorSize - 4; i += 4) {
      const id = part.readUInt32LE(i);
      if (id !== FREE) fatIds.push(id);
    }
    dif = part.readUInt32LE(sectorSize - 4);
  }
  if (fatIds.length !== countFat || new Set(fatIds).size !== countFat) return false;
  const fat: number[] = [];
  for (const id of fatIds) {
    const part = sector(id);
    if (!part) return false;
    for (let i = 0; i < sectorSize; i += 4) fat.push(part.readUInt32LE(i));
  }
  const seen = new Set<number>();
  const streams = new Set<string>();
  let entry = firstDirectory;
  while (entry !== END) {
    const part = sector(entry);
    if (!part || seen.has(entry) || entry >= fat.length) return false;
    seen.add(entry);
    for (let i = 0; i < sectorSize; i += 128) {
      const nameLength = part.readUInt16LE(i + 64);
      const kind = part[i + 66];
      if (!kind) continue;
      if (nameLength < 2 || nameLength > 64 || nameLength % 2 !== 0) return false;
      const name = part.toString("utf16le", i, i + nameLength - 2).toLowerCase();
      if (name === "vba" || name === "_vba_project" || name === "macros") return false;
      if (kind === 2) streams.add(name);
    }
    entry = fat[entry];
  }
  return streams.has("worddocument") && (streams.has("0table") || streams.has("1table"));
}

export async function validateApprovalAttachments(files: File[]): Promise<File[] | null> {
  const accepted: File[] = [];
  for (const file of files) {
    if (file.size < 1 || file.size > maxFileBytes || file.name.includes("\0")) return null;
    const extension = file.name.match(/\.([a-z0-9]{1,10})$/i)?.[1].toLowerCase();
    const type = extension && Object.hasOwn(typeByExtension, extension) ? typeByExtension[extension] : undefined;
    if (!type) return null;
    const declared = file.type.trim().toLowerCase();
    const aliases = type === "image/jpeg" ? ["image/jpg"] : type === "application/msword" ? ["application/x-ole-storage"] : type.endsWith("wordprocessingml.document") ? ["application/zip"] : [];
    if (declared && declared !== "application/octet-stream" && declared !== type && !aliases.includes(declared)) return null;
    let bytes: Buffer;
    try {
      bytes = Buffer.from(await file.arrayBuffer());
    } catch {
      return null;
    }
    const valid = type === "image/png" ? png(bytes) : type === "image/jpeg" ? jpeg(bytes) : type === "image/webp" ? webp(bytes) :
      type === "application/pdf" ? pdf(bytes) : type === "text/plain" ? plainText(bytes) : type === "application/msword" ? doc(bytes) : docx(bytes);
    if (!valid) return null;
    // Preserve bytes, name and last-modified metadata; normalize MIME only after content validation.
    accepted.push(file.type === type ? file : new File([file], file.name, { type, lastModified: file.lastModified }));
  }
  return accepted;
}
