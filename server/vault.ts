import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
import type {
  SealedVaultSummary,
  SealResponse,
  UnsealResponse,
  VaultLimits,
  VaultStateResponse,
} from "../src/types.ts";

function parsePositiveInt(raw: string | undefined, fallback: number, min: number, max: number): number {
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, Math.floor(parsed)));
}

const MAX_FILE_MB = parsePositiveInt(process.env.MAX_FILE_MB, 15, 1, 50);
export const VAULT_LIMITS: VaultLimits = {
  maxFileBytes: MAX_FILE_MB * 1024 * 1024,
  maxVaultEntries: parsePositiveInt(process.env.MAX_VAULT_ENTRIES, 100, 10, 1000),
  rateLimitPerMinute: parsePositiveInt(process.env.RATE_LIMIT_PER_MINUTE, 30, 5, 300),
};

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const MASTER_KEY_PATH = path.resolve(__dirname, "..", ".vault_master.key");

function loadOrCreateMasterKey(): Buffer {
  const envSecret = process.env.VAULT_MASTER_SECRET;
  if (envSecret && envSecret.trim().length >= 16) {
    return crypto.createHash("sha256").update(envSecret.trim()).digest();
  }
  try {
    if (fs.existsSync(MASTER_KEY_PATH)) {
      const hex = fs.readFileSync(MASTER_KEY_PATH, "utf8").trim();
      if (/^[0-9a-f]{64}$/i.test(hex)) {
        return Buffer.from(hex, "hex");
      }
    }
    const generated = crypto.randomBytes(32);
    fs.writeFileSync(MASTER_KEY_PATH, generated.toString("hex"), { mode: 0o600 });
    return generated;
  } catch {
    return crypto.randomBytes(32);
  }
}

const SERVER_MASTER_KEY = loadOrCreateMasterKey();

interface ShavaultEnvelope {
  magic: "SHAV1";
  vaultKey: string;
  filename: string;
  mimeType: string;
  originalBytes: number;
  compressedBytes: number;
  originalSha256: string;
  requiresPassphrase: boolean;
  saltHex: string;
  ivHex: string;
  authTagHex: string;
  ciphertextBase64: string;
  hmacHex: string;
  sealedAt: string;
}

interface StoredRecord {
  summary: SealedVaultSummary;
  envelope: ShavaultEnvelope;
}

const vaultStore = new Map<string, StoredRecord>();
let totalUnsealedCount = 0;

function deriveWrappingKey(salt: Buffer, passphrase?: string): Buffer {
  const passSalt =
    passphrase && passphrase.length > 0
      ? crypto.pbkdf2Sync(passphrase, salt, 60_000, 32, "sha256")
      : Buffer.alloc(32, 0);
  const ikm = Buffer.concat([SERVER_MASTER_KEY, passSalt]);
  const derived = crypto.hkdfSync(
    "sha256",
    ikm,
    salt,
    Buffer.from("SHAVAULT-MIT-V1"),
    32
  );
  return Buffer.from(derived);
}

function computeEnvelopeHmac(env: Omit<ShavaultEnvelope, "hmacHex">): string {
  const h = crypto.createHmac("sha256", SERVER_MASTER_KEY);
  h.update(
    `${env.magic}|${env.vaultKey}|${env.saltHex}|${env.ivHex}|${env.authTagHex}|${env.ciphertextBase64}`
  );
  return h.digest("hex");
}

export function getVaultState(): VaultStateResponse {
  const entries = Array.from(vaultStore.values())
    .map((r) => r.summary)
    .sort((a, b) => b.sealedAt.localeCompare(a.sealedAt));

  const totalOriginalBytes = entries.reduce((sum, e) => sum + e.originalBytes, 0);
  const totalBytesSaved = entries.reduce(
    (sum, e) => sum + Math.max(0, e.originalBytes - e.compressedBytes),
    0
  );

  return {
    totalSealedCount: entries.length,
    totalUnsealedCount,
    totalOriginalBytes,
    totalBytesSaved,
    limits: VAULT_LIMITS,
    entries,
  };
}

export function sealAttachment(params: {
  filename: string;
  mimeType: string;
  dataBase64: string;
  passphrase?: string;
}): SealResponse {
  const rawBuffer = Buffer.from(params.dataBase64, "base64");
  if (rawBuffer.length === 0) {
    throw new Error("Attachment payload is empty.");
  }
  if (rawBuffer.length > VAULT_LIMITS.maxFileBytes) {
    const maxMb = Math.round(VAULT_LIMITS.maxFileBytes / (1024 * 1024));
    throw new Error(`Attachment exceeds ${maxMb} MB limit.`);
  }

  const filename = params.filename.trim() || "attachment.bin";
  const mimeType = params.mimeType.trim() || "application/octet-stream";
  const passphrase = params.passphrase?.trim() || "";
  const requiresPassphrase = passphrase.length > 0;

  const originalSha256 = crypto.createHash("sha256").update(rawBuffer).digest("hex");
  const compressed = zlib.deflateSync(rawBuffer, { level: 9 });

  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const wrappingKey = deriveWrappingKey(salt, passphrase);

  const cipher = crypto.createCipheriv("aes-256-gcm", wrappingKey, iv);
  cipher.setAAD(Buffer.from(`${filename}|${originalSha256}`));
  const encrypted = Buffer.concat([cipher.update(compressed), cipher.final()]);
  const authTag = cipher.getAuthTag();

  const vaultKey = crypto
    .createHash("sha256")
    .update(
      Buffer.concat([
        Buffer.from(originalSha256, "hex"),
        salt,
        iv,
        SERVER_MASTER_KEY.subarray(0, 8),
      ])
    )
    .digest("hex");

  const sealedAt = new Date().toISOString();
  const baseEnvelope: Omit<ShavaultEnvelope, "hmacHex"> = {
    magic: "SHAV1",
    vaultKey,
    filename,
    mimeType,
    originalBytes: rawBuffer.length,
    compressedBytes: compressed.length,
    originalSha256,
    requiresPassphrase,
    saltHex: salt.toString("hex"),
    ivHex: iv.toString("hex"),
    authTagHex: authTag.toString("hex"),
    ciphertextBase64: encrypted.toString("base64"),
    sealedAt,
  };

  const envelope: ShavaultEnvelope = {
    ...baseEnvelope,
    hmacHex: computeEnvelopeHmac(baseEnvelope),
  };

  const savingsPercent =
    rawBuffer.length > 0
      ? Number((((rawBuffer.length - compressed.length) / rawBuffer.length) * 100).toFixed(1))
      : 0;

  const summary: SealedVaultSummary = {
    vaultKey,
    filename,
    mimeType,
    originalBytes: rawBuffer.length,
    compressedBytes: compressed.length,
    encryptedBytes: encrypted.length,
    savingsPercent,
    originalSha256,
    requiresPassphrase,
    sealedAt,
    unsealCount: 0,
  };

  if (!vaultStore.has(vaultKey) && vaultStore.size >= VAULT_LIMITS.maxVaultEntries) {
    const oldestKey = vaultStore.keys().next().value;
    if (oldestKey) {
      vaultStore.delete(oldestKey);
    }
  }
  vaultStore.set(vaultKey, { summary, envelope });

  return {
    entry: summary,
    shavaultContainer: JSON.stringify(envelope, null, 2),
  };
}

function decryptEnvelope(envelope: ShavaultEnvelope, passphrase?: string): UnsealResponse {
  if (envelope.magic !== "SHAV1") {
    throw new Error("Invalid .shavault container format.");
  }

  const { hmacHex, ...rest } = envelope;
  const expectedHmac = computeEnvelopeHmac(rest);
  if (
    !hmacHex ||
    hmacHex.length !== expectedHmac.length ||
    !crypto.timingSafeEqual(Buffer.from(hmacHex, "hex"), Buffer.from(expectedHmac, "hex"))
  ) {
    throw new Error("Container HMAC verification failed: file may be corrupted or sealed with a different key.");
  }

  const cleanPass = passphrase?.trim() || "";
  if (envelope.requiresPassphrase && !cleanPass) {
    throw new Error("This vault entry requires a passphrase to decrypt.");
  }

  const salt = Buffer.from(envelope.saltHex, "hex");
  const iv = Buffer.from(envelope.ivHex, "hex");
  const authTag = Buffer.from(envelope.authTagHex, "hex");
  const ciphertext = Buffer.from(envelope.ciphertextBase64, "base64");

  const wrappingKey = deriveWrappingKey(salt, cleanPass);

  let compressed: Buffer;
  try {
    const decipher = crypto.createDecipheriv("aes-256-gcm", wrappingKey, iv);
    decipher.setAAD(Buffer.from(`${envelope.filename}|${envelope.originalSha256}`));
    decipher.setAuthTag(authTag);
    compressed = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  } catch {
    throw new Error("Decryption failed: wrong passphrase or key mismatch.");
  }

  let restored: Buffer;
  try {
    restored = zlib.inflateSync(compressed, { maxOutputLength: VAULT_LIMITS.maxFileBytes });
  } catch {
    throw new Error("Decompression failed or payload exceeded safety output limit.");
  }
  const verifiedSha256 = crypto.createHash("sha256").update(restored).digest("hex");
  const bitExactMatch = verifiedSha256 === envelope.originalSha256;

  totalUnsealedCount += 1;

  const existing = vaultStore.get(envelope.vaultKey);
  if (existing) {
    existing.summary.unsealCount += 1;
  }

  const isText =
    envelope.mimeType.startsWith("text/") ||
    envelope.mimeType.includes("json") ||
    envelope.mimeType.includes("xml") ||
    /\.(txt|md|py|ts|tsx|js|json|csv|log|html|css|yml|yaml)$/i.test(envelope.filename);

  const textPreview = isText ? restored.subarray(0, 12_000).toString("utf8") : null;

  return {
    vaultKey: envelope.vaultKey,
    filename: envelope.filename,
    mimeType: envelope.mimeType,
    originalBytes: restored.length,
    compressedBytes: envelope.compressedBytes,
    originalSha256: envelope.originalSha256,
    verifiedSha256,
    bitExactMatch,
    dataBase64: restored.toString("base64"),
    textPreview,
  };
}

export function unsealByVaultKey(vaultKey: string, passphrase?: string): UnsealResponse {
  const cleanKey = vaultKey.trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(cleanKey)) {
    throw new Error("Enter a valid 64-character hexadecimal SHA-256 Vault Key.");
  }
  const record = vaultStore.get(cleanKey);
  if (!record) {
    throw new Error(
      "SHA-256 Vault Key not found in memory. Drop the .shavault file directly if it was created earlier."
    );
  }
  return decryptEnvelope(record.envelope, passphrase);
}

export function unsealByContainer(containerText: string, passphrase?: string): UnsealResponse {
  let parsed: ShavaultEnvelope;
  try {
    parsed = JSON.parse(containerText) as ShavaultEnvelope;
  } catch {
    throw new Error("Could not parse .shavault container file.");
  }
  return decryptEnvelope(parsed, passphrase);
}
