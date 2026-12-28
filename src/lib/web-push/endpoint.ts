import { ECDH } from "node:crypto";

/** Registration and delivery must agree about supported browser push services.
 * Reject credentials, alternative ports, fragments, invalid URLs and deceptive
 * suffixes before accepting a device or making a provider request. */
export function trustedPushEndpoint(raw: string): URL {
  try {
    if (raw.length > 2048 || raw !== raw.trim() || /[\u0000-\u0020\\]/.test(raw)) throw Error();
    const url = new URL(raw);
    if (url.protocol !== "https:" || url.username || url.password || url.port || url.hash) throw Error();
    const host = url.hostname.toLowerCase();
    if (!(host === "fcm.googleapis.com" || host.endsWith(".push.services.mozilla.com") || host.endsWith(".notify.windows.com") || host === "web.push.apple.com" || host.endsWith(".push.apple.com"))) throw Error();
    return url;
  } catch { throw Error("web_push_endpoint_invalid"); }
}

/** A syntactically correct key is not necessarily a valid P-256 point. */
export function validatedPushKeys(p256dh: string, auth: string) {
  try {
    if (!/^[A-Za-z0-9_-]{87}$/.test(p256dh) || !/^[A-Za-z0-9_-]{22}$/.test(auth)) throw Error();
    const publicKey = Buffer.from(p256dh, "base64url"), authKey = Buffer.from(auth, "base64url");
    if (publicKey.length !== 65 || publicKey[0] !== 4 || authKey.length !== 16 || publicKey.toString("base64url") !== p256dh || authKey.toString("base64url") !== auth) throw Error();
    const converted = ECDH.convertKey(publicKey, "prime256v1", undefined, undefined, "uncompressed");
    if (!Buffer.isBuffer(converted) || !converted.equals(publicKey)) throw Error();
    return { publicKey, authKey };
  } catch { throw Error("web_push_subscription_invalid"); }
}

/** Bound the actual stream, not merely a client-supplied Content-Length. */
export async function readPushSubscriptionJson(request: Request): Promise<unknown> {
  const limit = 8192;
  const declared = request.headers.get("content-length");
  if (declared !== null && (!/^\d+$/.test(declared) || Number(declared) > limit)) throw Error("web_push_body_too_large");
  if (!request.body) throw Error("web_push_body_invalid");
  const reader = request.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let bytes = 0, body = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > limit) { await reader.cancel(); throw Error("web_push_body_too_large"); }
      body += decoder.decode(value, { stream: true });
    }
    return JSON.parse(body + decoder.decode());
  } finally { reader.releaseLock(); }
}
