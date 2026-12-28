import { createHash, randomUUID } from "node:crypto";
import { validateApprovalAttachments } from "./attachment-validation";
import { feedbackMaxBytes, feedbackMaxFiles, type FeedbackAsset } from "./reviewer-feedback-contract";

const audioByExtension: Record<string, string> = {
  webm: "audio/webm", ogg: "audio/ogg", oga: "audio/ogg", m4a: "audio/mp4", mp4: "audio/mp4", mp3: "audio/mpeg", wav: "audio/wav",
};
const ascii = (bytes: Buffer, start: number, end: number) => bytes.toString("ascii", start, end);
function wav(bytes: Buffer) {
  if (bytes.length < 44 || ascii(bytes, 0, 4) !== "RIFF" || ascii(bytes, 8, 12) !== "WAVE" || bytes.readUInt32LE(4) + 8 !== bytes.length) return false;
  let format = false, data = false, offset = 12;
  while (offset + 8 <= bytes.length) {
    const kind = ascii(bytes, offset, offset + 4), length = bytes.readUInt32LE(offset + 4);
    const start = offset + 8, end = start + length;
    if (end > bytes.length) return false;
    if (kind === "fmt " && length >= 16) format = [1, 3, 6, 7, 0xfffe].includes(bytes.readUInt16LE(start)) && bytes.readUInt16LE(start + 2) >= 1 && bytes.readUInt16LE(start + 2) <= 8 && bytes.readUInt32LE(start + 4) >= 8000 && bytes.readUInt32LE(start + 4) <= 192000;
    if (kind === "data" && length > 0) data = true;
    offset = end + (length & 1);
  }
  return format && data && offset === bytes.length;
}
function ogg(bytes: Buffer) {
  let offset = 0, audio = false, payload = false;
  while (offset + 27 <= bytes.length) {
    if (ascii(bytes, offset, offset + 4) !== "OggS" || bytes[offset + 4] !== 0) return false;
    const segments = bytes[offset + 26], start = offset + 27 + segments;
    if (start > bytes.length) return false;
    let size = 0;
    for (let i = offset + 27; i < start; i++) size += bytes[i];
    const end = start + size;
    if (end > bytes.length) return false;
    if (!offset) audio = ascii(bytes, start, start + 8) === "OpusHead" || (bytes[start] === 1 && ascii(bytes, start + 1, start + 7) === "vorbis");
    else if (size > 0) payload = true;
    offset = end;
  }
  return audio && payload && offset === bytes.length;
}
function webm(bytes: Buffer, expectVideo = false) {
  // Parse bounded EBML element headers, WebM document type, the segment's
  // actual TrackEntry declarations and at least one cluster media block.
  // MediaRecorder can use unknown Segment/Cluster lengths.
  function vint(offset: number, limit: number, max: number, id = false) {
    if (offset >= limit || !bytes[offset]) return null;
    let mask = 0x80, length = 1;
    while (!(bytes[offset] & mask)) { mask >>>= 1; length++; }
    if (length > max || offset + length > limit) return null;
    let value = BigInt(id ? bytes[offset] : bytes[offset] & (mask - 1));
    for (let i = 1; i < length; i++) value = (value << BigInt(8)) | BigInt(bytes[offset + i]);
    const unknown = !id && value === (BigInt(1) << BigInt(length * 7)) - BigInt(1);
    if (!unknown && value > BigInt(Number.MAX_SAFE_INTEGER)) return null;
    return { value: Number(value), length, unknown };
  }
  let inspected = 0;
  function elements(start: number, limit: number, visitor: (id: number, from: number, to: number) => boolean): boolean {
    let offset = start;
    while (offset < limit) {
      if (++inspected > 120000) return false;
      const id = vint(offset, limit, 4, true);
      if (!id) return false;
      const size = vint(offset + id.length, limit, 8);
      if (!size) return false;
      const from = offset + id.length + size.length;
      if (size.unknown && id.value !== 0x18538067 && id.value !== 0x1f43b675) return false;
      const to = size.unknown ? limit : from + size.value;
      if (to > limit || !visitor(id.value, from, to)) return false;
      offset = to;
    }
    return offset === limit;
  }
  let document = false, segment = false, audio = false, video = false, block = false;
  const valid = elements(0, bytes.length, (id, from, to) => {
    if (id === 0x1a45dfa3) {
      return elements(from, to, (child, start, end) => {
        if (child === 0x4282) document = ascii(bytes, start, end) === "webm";
        return true;
      });
    }
    if (id !== 0x18538067) return true;
    segment = true;
    return elements(from, to, (child, start, end) => {
      if (child === 0x1654ae6b) return elements(start, end, (entry, first, last) => {
        if (entry !== 0xae) return true;
        let type = 0, codec = "";
        const ok = elements(first, last, (field, lo, hi) => {
          if (field === 0x83 && hi - lo === 1) type = bytes[lo];
          if (field === 0x86 && hi - lo <= 32) codec = ascii(bytes, lo, hi);
          return true;
        });
        if (type === 1) { if (!["V_VP8","V_VP9","V_AV1"].includes(codec)) return false; video = true; }
        if (type === 2) { if (!["A_OPUS","A_VORBIS"].includes(codec)) return false; audio = true; }
        return ok;
      });
      if (child === 0x1f43b675) return elements(start, end, (field, lo, hi) => {
        if (field === 0xa3 && hi - lo > 4) block = true;
        if (field === 0xa0) return elements(lo, hi, (nested, low, high) => { if (nested === 0xa1 && high - low > 4) block = true; return true; });
        return true;
      });
      return true;
    });
  });
  return valid && document && segment && block && (expectVideo ? video : audio && !video);
}
function mp4(bytes: Buffer, expectVideo = false) {
  if (bytes.length < 48 || ascii(bytes, 4, 8) !== "ftyp") return false;
  let audio = false, video = false, data = false, movie = false;
  function scan(start: number, end: number, depth: number): boolean {
    if (depth > 5) return false;
    let offset = start;
    while (offset + 8 <= end) {
      let size = bytes.readUInt32BE(offset), header = 8;
      const kind = ascii(bytes, offset + 4, offset + 8);
      if (size === 1) {
        if (offset + 16 > end) return false;
        const extended = bytes.readBigUInt64BE(offset + 8);
        if (extended > BigInt(end - offset)) return false;
        size = Number(extended); header = 16;
      }
      if (size === 0) size = end - offset;
      if (size < header || offset + size > end) return false;
      const body = offset + header;
      if (kind === "moov") movie = true;
      if (kind === "mdat" && size > header) data = true;
      if (kind === "hdlr" && size >= header + 12) {
        const handler = ascii(bytes, body + 8, body + 12);
        if (handler === "soun") audio = true;
        if (handler === "vide") video = true;
      }
      if (["moov", "trak", "mdia"].includes(kind) && !scan(body, offset + size, depth + 1)) return false;
      offset += size;
    }
    return offset === end;
  }
  return scan(0, bytes.length, 0) && (expectVideo ? video : audio && !video) && movie && data;
}
function mp3(bytes: Buffer) {
  let offset = 0;
  if (ascii(bytes, 0, 3) === "ID3") {
    if (bytes.length < 10 || Array.from(bytes.subarray(6, 10)).some(v => v > 127)) return false;
    offset = 10 + [...bytes.subarray(6, 10)].reduce((sum, value) => sum * 128 + value, 0) + ((bytes[5] & 0x10) ? 10 : 0);
  }
  let frames = 0;
  while (offset + 4 <= bytes.length) {
    if (bytes.length - offset === 128 && ascii(bytes, offset, offset + 3) === "TAG") { offset += 128; break; }
    const header = bytes.readUInt32BE(offset);
    const version = (header >>> 19) & 3, layer = (header >>> 17) & 3, index = (header >>> 12) & 15, rateIndex = (header >>> 10) & 3;
    if ((header >>> 21) !== 0x7ff || version === 1 || layer !== 1 || !index || index === 15 || rateIndex === 3) return false;
    const kbps = (version === 3 ? [0,32,40,48,56,64,80,96,112,128,160,192,224,256,320] : [0,8,16,24,32,40,48,56,64,80,96,112,128,144,160])[index];
    const rate = [44100,48000,32000][rateIndex] / (version === 3 ? 1 : version === 2 ? 2 : 4);
    const length = Math.floor((version === 3 ? 144000 : 72000) * kbps / rate) + ((header >>> 9) & 1);
    if (length <= 4 || offset + length > bytes.length) return false;
    offset += length; frames += 1;
  }
  return frames >= 2 && offset === bytes.length;
}
export async function validatedFeedbackFiles(files: File[]) {
  if (files.length > feedbackMaxFiles || files.reduce((sum, file) => sum + file.size, 0) > feedbackMaxBytes) return null;
  const result: { file: File; name: string; sha256: string }[] = [];
  for (const file of files) {
    if (!file.size || file.name.length > 180 || /[\x00-\x1f\x7f/\\]/.test(file.name) || !file.name.trim()) return null;
    const extension = file.name.match(/\.([a-z0-9]{1,10})$/i)?.[1].toLowerCase() ?? "";
    let mime = Object.hasOwn(audioByExtension, extension) ? audioByExtension[extension] : undefined;
    let normalized: File;
    let bytes: Buffer;
    try { bytes = Buffer.from(await file.arrayBuffer()); } catch { return null; }
    if (bytes.length !== file.size) return null;
    if (mime) {
      const declared = file.type.split(";", 1)[0].trim().toLowerCase();
      // MP4/WebM may contain a microphone-only note or an attached screen/video clip.
      if (extension === "mp4" && mp4(bytes, true)) mime = "video/mp4";
      if (extension === "webm" && webm(bytes, true)) mime = "video/webm";
      const aliases = mime === "audio/mp4" ? ["audio/x-m4a", "video/mp4"] : mime === "audio/wav" ? ["audio/x-wav", "audio/wave", "audio/vnd.wave"] : mime === "audio/ogg" ? ["application/ogg"] : mime === "audio/webm" ? ["video/webm"] : ["audio/mp3"];
      if (declared && declared !== "application/octet-stream" && declared !== mime && !aliases.includes(declared)) return null;
      if (!(mime === "video/webm" ? webm(bytes, true) : mime === "video/mp4" ? mp4(bytes, true) : mime === "audio/webm" ? webm(bytes) : mime === "audio/ogg" ? ogg(bytes) : mime === "audio/mp4" ? mp4(bytes) : mime === "audio/wav" ? wav(bytes) : mp3(bytes))) return null;
      normalized = new File([file], file.name, { type: mime, lastModified: file.lastModified });
    } else {
      const validated = await validateApprovalAttachments([file]);
      if (!validated?.[0]) return null;
      normalized = validated[0];
    }
    result.push({ file: normalized, name: file.name, sha256: createHash("sha256").update(bytes).digest("hex") });
  }
  return result;
}
export type ValidatedFeedback = NonNullable<Awaited<ReturnType<typeof validatedFeedbackFiles>>>;

export function feedbackFingerprint(decision: string, note: string, files: ValidatedFeedback) {
  return createHash("sha256").update(JSON.stringify([decision, note, files.map(({ file, name, sha256 }) => [name, file.type, file.size, sha256])])).digest("hex");
}
export function stageFeedbackAssets(requestId: string, actor: string, files: ValidatedFeedback) {
  const attempt = randomUUID();
  return files.map(({ file, name, sha256 }) => {
    const id = randomUUID();
    const metadata: FeedbackAsset = { id, path: `${requestId}/${actor}/${attempt}/${id}`, name, mime: file.type, bytes: file.size, sha256 };
    return { file, metadata };
  });
}
