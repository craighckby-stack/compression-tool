import express from "express";
import type { NextFunction, Request, Response } from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  getVaultState,
  sealAttachment,
  unsealByContainer,
  unsealByVaultKey,
  VAULT_LIMITS,
} from "./server/vault.ts";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const rateBuckets = new Map<string, number[]>();

function vaultRateLimit(req: Request, res: Response, next: NextFunction) {
  const ip = req.ip || req.socket.remoteAddress || "unknown";
  const now = Date.now();
  const windowMs = 60_000;
  const recent = (rateBuckets.get(ip) || []).filter((ts) => now - ts < windowMs);

  if (recent.length >= VAULT_LIMITS.rateLimitPerMinute) {
    res.status(429).json({
      error: `Rate limit reached (${VAULT_LIMITS.rateLimitPerMinute} operations/minute). Wait a moment and retry.`,
    });
    return;
  }

  recent.push(now);
  rateBuckets.set(ip, recent);

  if (rateBuckets.size > 500) {
    for (const [key, timestamps] of rateBuckets.entries()) {
      if (timestamps.every((ts) => now - ts >= windowMs)) {
        rateBuckets.delete(key);
      }
    }
  }

  next();
}

async function startServer() {
  const app = express();
  const port = Number(process.env.PORT || 3000);
  const maxJsonBytes = Math.ceil((VAULT_LIMITS.maxFileBytes * 4) / 3) + 2 * 1024 * 1024;

  app.set("trust proxy", true);
  app.use(express.json({ limit: maxJsonBytes }));

  app.get("/api/health", (_req: Request, res: Response) => {
    res.json({ ok: true, service: "Cryptographic Compression Tool", limits: VAULT_LIMITS });
  });

  app.get("/api/vault/state", (_req: Request, res: Response) => {
    res.json(getVaultState());
  });

  app.post("/api/vault/seal", vaultRateLimit, (req: Request, res: Response) => {
    const body = req.body as {
      filename?: unknown;
      mimeType?: unknown;
      dataBase64?: unknown;
      passphrase?: unknown;
    };
    if (typeof body.dataBase64 !== "string" || !body.dataBase64) {
      res.status(400).json({ error: "Attachment data is required." });
      return;
    }
    try {
      const result = sealAttachment({
        filename: typeof body.filename === "string" ? body.filename : "attachment.bin",
        mimeType: typeof body.mimeType === "string" ? body.mimeType : "application/octet-stream",
        dataBase64: body.dataBase64,
        passphrase: typeof body.passphrase === "string" ? body.passphrase : undefined,
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : "Failed to seal attachment.",
      });
    }
  });

  app.post("/api/vault/unseal", vaultRateLimit, (req: Request, res: Response) => {
    const body = req.body as {
      vaultKey?: unknown;
      containerText?: unknown;
      passphrase?: unknown;
    };
    try {
      const passphrase = typeof body.passphrase === "string" ? body.passphrase : undefined;
      const result =
        typeof body.containerText === "string" && body.containerText.trim()
          ? unsealByContainer(body.containerText, passphrase)
          : unsealByVaultKey(typeof body.vaultKey === "string" ? body.vaultKey : "", passphrase);
      res.json(result);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : "Failed to unseal vault payload.",
      });
    }
  });

  if (process.env.NODE_ENV !== "production") {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.join(__dirname, "dist");
    app.use(express.static(distDir));
    app.get("*", (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, "index.html"));
    });
  }

  app.listen(port, "0.0.0.0", () => {
    console.log(`Cryptographic Compression Tool listening on http://0.0.0.0:${port}`);
  });
}

startServer();
