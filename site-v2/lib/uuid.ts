/*
 * A random version 4 UUID, for code that runs in the learner's browser.
 *
 * crypto.randomUUID arrived in Safari 15.4 (iOS/iPadOS 15.4). On an older
 * iPad it is missing, and calling it threw before the request that opens a
 * video was sent, so the video never loaded. crypto.getRandomValues has been
 * in every browser we support for years, so it builds the same UUID where
 * randomUUID is absent. Server code can keep using crypto.randomUUID.
 */
export function randomUUID(): string {
  const c = globalThis.crypto;
  if (typeof c?.randomUUID === "function") return c.randomUUID();
  const bytes = new Uint8Array(16);
  c.getRandomValues(bytes);
  bytes[6] = (bytes[6] & 0x0f) | 0x40; // version 4
  bytes[8] = (bytes[8] & 0x3f) | 0x80; // RFC 4122 variant
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join(
    "",
  );
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
