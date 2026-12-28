import "server-only";
import { createHash } from "node:crypto";

export type PasswordSafety = "not-found" | "compromised" | "unavailable";

// Pwned Passwords uses a SHA-1 range lookup, not SHA-1 password storage.
// Only the first five hexadecimal characters leave the server. Never log,
// persist, or transmit the password, full hash, email, or user identity.
export async function screenNewPassword(password: string, fetcher: typeof fetch = fetch): Promise<PasswordSafety> {
  const digest = createHash("sha1").update(password, "utf8").digest("hex").toUpperCase();
  const prefix = digest.slice(0, 5);
  const suffix = digest.slice(5);
  try {
    const response = await fetcher("https://api.pwnedpasswords.com/range/" + prefix, {
      method: "GET", redirect: "error", cache: "no-store", credentials: "omit",
      headers: { "Accept": "text/plain", "Add-Padding": "true", "User-Agent": "EBA-Hub-Password-Safety" },
      signal: AbortSignal.timeout(4000),
    });
    if (!response.ok || !response.body) return "unavailable";
    // A normal padded result is around 50KB. Bound memory even if the remote
    // endpoint returns a malformed or unexpectedly large response.
    const reader = response.body.getReader();
    const decoder = new TextDecoder("utf-8", { fatal: true });
    let bytes = 0, text = "";
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        bytes += value.byteLength;
        if (bytes > 262144) { await reader.cancel(); return "unavailable"; }
        text += decoder.decode(value, { stream: true });
      }
      text += decoder.decode();
    } finally { reader.releaseLock(); }
    const rows = text.split(/\r?\n/).filter(Boolean);
    if (!rows.length) return "unavailable";
    let compromised = false;
    for (const row of rows) {
      const match = /^([A-F0-9]{35}):(\d+)$/i.exec(row.trim());
      if (!match) return "unavailable";
      if (match[1].toUpperCase() === suffix && Number(match[2]) > 0) compromised = true;
    }
    return compromised ? "compromised" : "not-found";
  } catch { return "unavailable"; }
}

export const compromisedPasswordMessage = "This password has appeared in a known data breach. Choose a different password.";
export const passwordCheckUnavailableMessage = "Password safety checks are temporarily unavailable. Please retry.";
