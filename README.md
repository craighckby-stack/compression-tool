# Cryptographic Compression Tool

An open-source, MIT-licensed web utility that compresses any attached file with **zlib level-9 deflate**, seals it with **AES-256-GCM** authenticated encryption and **HMAC-SHA256** integrity verification, and binds it to a singular 64-character **SHA-256 Vault Key** alongside a portable `.shavault` container.

> **Important Note on Hashing vs. Compression/Encryption:** Raw SHA-256 is a one-way cryptographic digest and cannot store or "decrypt" arbitrary files on its own. This tool solves the practical goal by **compressing first** (`zlib`), **encrypting the compressed payload** (`AES-256-GCM` + `HKDF-SHA256` + optional `PBKDF2` passphrase), and indexing the sealed container under a **64-character SHA-256 lookup key**.

## Features

- **Compress-Then-Encrypt Pipeline**: Runs `zlib.deflateSync` (level 9) *before* encryption so structured documents, logs, source code, and text payloads shrink significantly before ciphertext expansion.
- **Authenticated Encryption (`AES-256-GCM`)**: Derives a unique per-file key via `HKDF-SHA256` using a fresh 16-byte salt, server master secret (`VAULT_MASTER_SECRET`), and optional user passphrase (`PBKDF2`, 60,000 SHA-256 iterations).
- **Tamper-Evident `.shavault` Containers**: Signs every container with `HMAC-SHA256` and binds the original filename and checksum via AES-GCM Additional Authenticated Data (AAD).
- **Bit-Exact Verification**: Unsealing validates the HMAC, decrypts, inflates within safety bounds, and verifies that the restored payload matches the original SHA-256 hash byte-for-byte.
- **Built-In Safety Limits**:
  - `15 MB` default max file size (`MAX_FILE_MB`)
  - Decompression bomb protection (`maxOutputLength` enforced during `zlib.inflateSync`)
  - `100`-entry rolling in-memory cache (`MAX_VAULT_ENTRIES`) so RAM stays bounded (`.shavault` files can still be unpacked anytime even after eviction)
  - `30` requests/minute per-IP rate limit on seal/unseal endpoints (`RATE_LIMIT_PER_MINUTE`)

## Quick Start

### 1. Install dependencies

```bash
npm install
```

### 2. Configure environment (optional)

Copy `.env.example` to `.env` if you want to customize the secret key or limits:

```bash
cp .env.example .env
```

Environment variables:

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `3000` | HTTP server port |
| `NODE_ENV` | `development` | Set to `production` when serving the built `dist/` bundle |
| `VAULT_MASTER_SECRET` | Auto-generated `.vault_master.key` | Server secret used for HKDF & HMAC key derivation (min 16 chars recommended) |
| `MAX_FILE_MB` | `15` | Maximum file upload size in MB (1–50) |
| `MAX_VAULT_ENTRIES` | `100` | Maximum sealed entries kept in the rolling memory ledger (10–1000) |
| `RATE_LIMIT_PER_MINUTE` | `30` | Per-IP seal/unseal API rate limit per minute (5–300) |

> **Security Tip:** Before deploying publicly, set a strong `VAULT_MASTER_SECRET` in your environment so `.shavault` containers remain decryptable across server restarts and container rebuilds. Never commit `.env` or `.vault_master.key` to Git (both are excluded in `.gitignore`).

### 3. Run in development

```bash
npm run dev
```

Open `http://localhost:3000` in your browser.

### 4. Build & run in production

```bash
npm run build
NODE_ENV=production npm start
```

## How to Use

### Web Workbench

1. **Compress & Seal**:
   - Drag and drop any file (or click **Load sample attachment**) into the **Compress & Seal Attachment** panel.
   - Optionally enter a passphrase to add a PBKDF2 key-hardening layer.
   - Click **Compress & Seal into SHA Key** to inspect compression savings, copy the 64-character SHA-256 Vault Key, or download the `<filename>.shavault` bundle.
2. **Unseal & Verify**:
   - Paste a 64-character SHA-256 Vault Key (for entries still in the active memory ledger) **or** drop any downloaded `.shavault` file.
   - Enter the passphrase if one was set during sealing.
   - Click **Unseal & Restore Original File** to verify HMAC + SHA-256 bit-exact parity, preview text/images inline, and download the restored original file.

### HTTP API

- `GET /api/health` — Returns service status and active `limits`.
- `GET /api/vault/state` — Returns aggregate stats, active limits, and rolling ledger summaries.
- `POST /api/vault/seal` — Body: `{ filename, mimeType, dataBase64, passphrase? }` -> Returns `{ entry, shavaultContainer }`.
- `POST /api/vault/unseal` — Body: `{ vaultKey?, containerText?, passphrase? }` -> Returns restored file payload, SHA-256 verification status, and optional text preview.

## `.shavault` Container Format (`SHAV1`)

```json
{
  "magic": "SHAV1",
  "vaultKey": "<64-char hex SHA-256 handle>",
  "filename": "example.txt",
  "mimeType": "text/plain",
  "originalBytes": 800,
  "compressedBytes": 37,
  "originalSha256": "<64-char hex SHA-256>",
  "requiresPassphrase": false,
  "saltHex": "<32-char hex>",
  "ivHex": "<24-char hex>",
  "authTagHex": "<32-char hex>",
  "ciphertextBase64": "<base64>",
  "hmacHex": "<64-char hex HMAC-SHA256>",
  "sealedAt": "2026-12-27T10:50:00.000Z"
}
```

## License

Released under the [MIT License](./LICENSE).
