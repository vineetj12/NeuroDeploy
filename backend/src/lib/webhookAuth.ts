import { createHmac, timingSafeEqual } from "node:crypto";

export function verifyVercelSignature(rawBody: Buffer, signature: string, secret: string): boolean {
  const expected = createHmac("sha1", secret).update(rawBody).digest("hex");
  try {
    return timingSafeEqual(Buffer.from(`sha1=${expected}`), Buffer.from(signature));
  } catch {
    return false;
  }
}

export function verifyGitHubSignature(rawBody: Buffer, signature: string, secret: string): boolean {
  const expected = createHmac("sha256", secret).update(rawBody).digest("hex");
  try {
    return timingSafeEqual(Buffer.from(`sha256=${expected}`), Buffer.from(signature));
  } catch {
    return false;
  }
}
