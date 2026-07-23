/**
 * Widget shared-secret hashing for News Central for ServiceNow.
 *
 * The ServiceNow Employee Center widget authenticates to the public read route
 * with a bearer token. We store a SHA-256 hex of that token (widget_token_hash)
 * so an incoming request can be matched to its instance with a single indexed
 * lookup, without decrypting every row. The reversible AES copy (widget_token)
 * exists only so an admin can reveal the value in the UI.
 */

import { createHash, timingSafeEqual } from "node:crypto";

export function hashWidgetToken(plaintext: string): string {
  return createHash("sha256").update(plaintext, "utf8").digest("hex");
}

/** Constant-time comparison of two hex-encoded SHA-256 digests. */
export function safeHashEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a, "hex");
  const bb = Buffer.from(b, "hex");
  if (ba.length !== bb.length) return false;
  return timingSafeEqual(ba, bb);
}
