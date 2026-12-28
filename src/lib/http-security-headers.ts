/** Enforced baseline policy; no blanket script/connect restrictions that could
 * break Next.js hydration, real-time messaging, recording or calendar auth.
 * Strict script nonces need a separate, measured rollout with the PPR shell. */
export const appSecurityHeaders = [
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "no-referrer" },
  { key: "Permissions-Policy", value: "camera=(self), microphone=(self)" },
];
