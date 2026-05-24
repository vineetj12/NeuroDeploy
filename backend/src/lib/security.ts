import bcrypt from "bcrypt";
import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from "node:crypto";
import { prisma } from "../PrismaClientManager/index.ts";
import { JWT_SECRET } from "../envdata/data.ts";

const SALT_ROUNDS = 12;
const ALGORITHM = "aes-256-gcm";

const ENCRYPTION_KEY = scryptSync(
  JWT_SECRET || "fallback-change-in-prod",
  "neurodeploy-credential-salt",
  32
);

export async function hashPassword(plaintext: string): Promise<string> {
  return bcrypt.hash(plaintext, SALT_ROUNDS);
}

export async function verifyPassword(plaintext: string, hash: string): Promise<boolean> {
  return bcrypt.compare(plaintext, hash);
}

export function encryptSecret(plaintext: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv(ALGORITHM, ENCRYPTION_KEY, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, encrypted]).toString("base64");
}

export function decryptSecret(packed: string): string {
  const buf = Buffer.from(packed, "base64");
  const iv = buf.subarray(0, 12);
  const tag = buf.subarray(12, 28);
  const encrypted = buf.subarray(28);

  const decipher = createDecipheriv(ALGORITHM, ENCRYPTION_KEY, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString("utf8");
}

export function decryptSecretSafe(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    return decryptSecret(value);
  } catch {
    return value;
  }
}

export async function migrateCredentialsToEncrypted(): Promise<void> {
  const all = await prisma.userCredential.findMany();
  let migrated = 0;

  for (const cred of all) {
    if (cred.secret.length > 40 && !cred.secret.startsWith("gh") && !cred.secret.startsWith("Bearer")) {
      continue;
    }
    await prisma.userCredential.update({
      where: { id: cred.id },
      data: { secret: encryptSecret(cred.secret) },
    });
    migrated += 1;
  }

  const modelKeys = await prisma.userModelKey.findMany();
  for (const key of modelKeys) {
    if (key.apiKey.length > 40 && !key.apiKey.startsWith("sk-") && !key.apiKey.startsWith("gsk-")) {
      continue;
    }
    await prisma.userModelKey.update({
      where: { id: key.id },
      data: { apiKey: encryptSecret(key.apiKey) },
    });
    migrated += 1;
  }

  console.log(`[migration] Encrypted ${migrated} secrets`);
}
