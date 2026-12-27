export interface SealedVaultSummary {
  vaultKey: string;
  filename: string;
  mimeType: string;
  originalBytes: number;
  compressedBytes: number;
  encryptedBytes: number;
  savingsPercent: number;
  originalSha256: string;
  requiresPassphrase: boolean;
  sealedAt: string;
  unsealCount: number;
}

export interface SealResponse {
  entry: SealedVaultSummary;
  shavaultContainer: string;
}

export interface UnsealResponse {
  vaultKey: string;
  filename: string;
  mimeType: string;
  originalBytes: number;
  compressedBytes: number;
  originalSha256: string;
  verifiedSha256: string;
  bitExactMatch: boolean;
  dataBase64: string;
  textPreview: string | null;
}

export interface VaultLimits {
  maxFileBytes: number;
  maxVaultEntries: number;
  rateLimitPerMinute: number;
}

export interface VaultStateResponse {
  totalSealedCount: number;
  totalUnsealedCount: number;
  totalOriginalBytes: number;
  totalBytesSaved: number;
  limits: VaultLimits;
  entries: SealedVaultSummary[];
}
