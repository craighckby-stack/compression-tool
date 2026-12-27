import { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  Check,
  Copy,
  Download,
  FileArchive,
  KeyRound,
  Lock,
  ShieldCheck,
  Unlock,
  Upload,
} from "lucide-react";
import heroVaultImg from "./assets/images/shavault_obsidian_core_1798368113950.jpg";
import type { SealResponse, UnsealResponse, VaultStateResponse } from "./types.ts";

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result as string;
      const commaIdx = result.indexOf(",");
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error("Failed to read file."));
    reader.readAsDataURL(file);
  });
}

function triggerBase64Download(base64: string, filename: string, mimeType: string) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  const blob = new Blob([bytes], { type: mimeType || "application/octet-stream" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function triggerTextDownload(text: string, filename: string) {
  const blob = new Blob([text], { type: "application/json;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export default function App() {
  const [vaultState, setVaultState] = useState<VaultStateResponse | null>(null);
  const [imgFailed, setImgFailed] = useState(false);

  // Gate 1: Seal Attachment state
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [sealPassphrase, setSealPassphrase] = useState("");
  const [sealing, setSealing] = useState(false);
  const [sealError, setSealError] = useState<string | null>(null);
  const [sealResult, setSealResult] = useState<SealResponse | null>(null);
  const [copiedKey, setCopiedKey] = useState(false);
  const [dragSealActive, setDragSealActive] = useState(false);
  const sealInputRef = useRef<HTMLInputElement | null>(null);

  // Gate 2: Unseal state
  const [unsealKeyInput, setUnsealKeyInput] = useState("");
  const [unsealContainerText, setUnsealContainerText] = useState<string | null>(null);
  const [unsealContainerName, setUnsealContainerName] = useState<string | null>(null);
  const [unsealPassphrase, setUnsealPassphrase] = useState("");
  const [unsealing, setUnsealing] = useState(false);
  const [unsealError, setUnsealError] = useState<string | null>(null);
  const [unsealResult, setUnsealResult] = useState<UnsealResponse | null>(null);
  const [dragUnsealActive, setDragUnsealActive] = useState(false);
  const unsealFileRef = useRef<HTMLInputElement | null>(null);

  const fetchVaultState = async () => {
    try {
      const res = await fetch("/api/vault/state");
      if (res.ok) {
        setVaultState((await res.json()) as VaultStateResponse);
      }
    } catch {
      // ignore initial poll hiccup
    }
  };

  useEffect(() => {
    fetchVaultState();
  }, []);

  const maxFileBytes = vaultState?.limits.maxFileBytes ?? 15 * 1024 * 1024;
  const maxFileMb = Math.round(maxFileBytes / (1024 * 1024));
  const maxVaultEntries = vaultState?.limits.maxVaultEntries ?? 100;
  const rateLimitPerMinute = vaultState?.limits.rateLimitPerMinute ?? 30;

  const selectFileForSeal = (file: File) => {
    if (file.size === 0) {
      setSelectedFile(null);
      setSealError("Attachment is empty (0 bytes). Choose a non-empty file.");
      return;
    }
    if (file.size > maxFileBytes) {
      setSelectedFile(null);
      setSealError(
        `"${file.name}" is ${formatBytes(file.size)}, which exceeds the ${maxFileMb} MB per-file limit.`
      );
      return;
    }
    setSelectedFile(file);
    setSealError(null);
  };

  const handleSealSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile) {
      setSealError("Attach any file first to compress and seal it.");
      return;
    }
    if (selectedFile.size > maxFileBytes) {
      setSealError(`Attachment exceeds the ${maxFileMb} MB per-file limit.`);
      return;
    }
    setSealing(true);
    setSealError(null);
    try {
      const dataBase64 = await fileToBase64(selectedFile);
      const res = await fetch("/api/vault/seal", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          filename: selectedFile.name,
          mimeType: selectedFile.type || "application/octet-stream",
          dataBase64,
          passphrase: sealPassphrase,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setSealError(json.error || "Failed to seal attachment.");
      } else {
        const sealed = json as SealResponse;
        setSealResult(sealed);
        setUnsealKeyInput(sealed.entry.vaultKey);
        setUnsealContainerText(null);
        setUnsealContainerName(null);
        await fetchVaultState();
      }
    } catch (err) {
      setSealError(err instanceof Error ? err.message : "Failed to read attachment.");
    } finally {
      setSealing(false);
    }
  };

  const handleLoadSampleFile = () => {
    const sampleContent = [
      "# Cryptographic Compression Tool · Sample Payload",
      "License: MIT · Free Open Utility",
      "Pipeline: zlib level-9 deflate -> AES-256-GCM + HKDF-SHA256 -> HMAC-SHA256 integrity seal.",
      "Repeating structured blocks illustrate lossless deflate compression before encryption.",
      ...Array.from({ length: 18 }, (_, i) => `Record ${String(i + 1).padStart(3, "0")} | Integrity: SHA-256 | Cipher: AES-256-GCM | Payload Check OK`),
    ].join("\n");
    const file = new File([sampleContent], "sample_payload.txt", { type: "text/plain" });
    selectFileForSeal(file);
  };

  const handleCopyKey = async () => {
    if (!sealResult) return;
    await navigator.clipboard.writeText(sealResult.entry.vaultKey);
    setCopiedKey(true);
    setTimeout(() => setCopiedKey(false), 1800);
  };

  const handleUnsealSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!unsealContainerText && !unsealKeyInput.trim()) {
      setUnsealError("Paste a 64-character SHA-256 Vault Key or drop a .shavault container file.");
      return;
    }
    setUnsealing(true);
    setUnsealError(null);
    setUnsealResult(null);
    try {
      const res = await fetch("/api/vault/unseal", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          vaultKey: unsealContainerText ? undefined : unsealKeyInput.trim(),
          containerText: unsealContainerText || undefined,
          passphrase: unsealPassphrase,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setUnsealError(json.error || "Unseal failed.");
      } else {
        setUnsealResult(json as UnsealResponse);
        await fetchVaultState();
      }
    } catch {
      setUnsealError("Network error while unsealing payload.");
    } finally {
      setUnsealing(false);
    }
  };

  const handleContainerFile = async (file: File) => {
    const text = await file.text();
    setUnsealContainerText(text);
    setUnsealContainerName(file.name);
    setUnsealError(null);
  };

  const isPreviewableImage =
    unsealResult &&
    unsealResult.mimeType.startsWith("image/") &&
    unsealResult.originalBytes < 4 * 1024 * 1024;

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 flex flex-col">
      {/* Top Bar Contract: 3 zones, gap-8, single-line controls */}
      <header className="sticky top-0 z-30 bg-zinc-950/90 backdrop-blur border-b border-zinc-800/80">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <a
            href="#top"
            className="text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0"
          >
            Cryptographic Compression Tool
          </a>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-zinc-400">
            <a href="#workbench" className="hover:text-white transition-colors whitespace-nowrap shrink-0">
              Workbench
            </a>
            <a href="#how-it-works" className="hover:text-white transition-colors whitespace-nowrap shrink-0">
              Architecture
            </a>
            <a href="#ledger" className="hover:text-white transition-colors whitespace-nowrap shrink-0">
              Vault Ledger
            </a>
          </nav>

          <div className="flex items-center shrink-0">
            <a
              href="#workbench"
              className="px-4 py-2 text-xs font-semibold text-zinc-950 bg-amber-400 rounded-md hover:bg-amber-300 transition-colors whitespace-nowrap shrink-0"
            >
              Seal Attachment
            </a>
          </div>
        </div>
      </header>

      <main id="top" className="flex-1">
        {/* Hero Split */}
        <section className="max-w-7xl mx-auto px-6 pt-12 pb-10">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
            <div className="lg:col-span-6 flex flex-col justify-center">
              <div className="text-xs font-mono text-amber-400 tracking-wide mb-3">
                MIT-Licensed · Free Compression &amp; Authenticated Encryption
              </div>
              <h1
                className="font-bold tracking-tight text-white leading-[1.08]"
                style={{ fontSize: "clamp(2.25rem, 4vw, 3.65rem)", textWrap: "balance" }}
              >
                Compress and seal any file under one SHA-256 key.
              </h1>
              <p className="mt-5 text-base text-zinc-400 leading-relaxed max-w-xl">
                Attach any document, image, archive, or binary up to {maxFileMb} MB. Cryptographic Compression Tool runs zlib level-9 deflate, seals the payload with AES-256-GCM and HMAC-SHA256, and generates a 64-character SHA-256 Vault Key alongside an exportable .shavault container.
              </p>

              <div className="mt-7 flex flex-wrap items-center gap-4">
                <a
                  href="#workbench"
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-zinc-950 bg-amber-400 rounded-md hover:bg-amber-300 transition-colors whitespace-nowrap"
                >
                  Open Workbench
                  <ArrowRight className="w-4 h-4" />
                </a>
                <a
                  href="#how-it-works"
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-zinc-200 border border-zinc-800 rounded-md hover:border-zinc-600 transition-colors whitespace-nowrap"
                >
                  Inspect Pipeline
                </a>
              </div>
            </div>

            <div className="lg:col-span-6">
              <div className="relative h-full min-h-[280px] rounded-xl overflow-hidden border border-zinc-800 bg-zinc-900">
                {!imgFailed ? (
                  <img
                    src={heroVaultImg}
                    alt="Anodized titanium and dark obsidian cryptographic vault cube"
                    referrerPolicy="no-referrer"
                    onError={() => setImgFailed(true)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex flex-col items-center justify-center p-8 bg-gradient-to-br from-zinc-900 via-zinc-950 to-zinc-900">
                    <Lock className="w-12 h-12 text-amber-400 mb-3" />
                    <div className="font-mono text-sm text-zinc-300">Cryptographic Compression Core</div>
                  </div>
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-zinc-950/90 via-zinc-950/20 to-transparent pointer-events-none" />
                <div className="absolute bottom-4 left-5 right-5 flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-zinc-300">
                  <span>zlib Level-9 · AES-256-GCM · HMAC-SHA256</span>
                  <span className="text-amber-400">MIT License · {maxFileMb} MB Limit</span>
                </div>
              </div>
            </div>
          </div>

          {/* Full-width 4-Column Live KPI Strip */}
          <div className="mt-10 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-zinc-900/70 border border-zinc-800 rounded-lg p-5">
              <div className="text-xs text-zinc-400">Attachments Sealed</div>
              <div className="mt-1.5 text-2xl font-bold font-mono text-white tabular-nums">
                {vaultState ? vaultState.totalSealedCount : 0}
              </div>
            </div>

            <div className="bg-zinc-900/70 border border-zinc-800 rounded-lg p-5">
              <div className="text-xs text-zinc-400">Verified Unseals</div>
              <div className="mt-1.5 text-2xl font-bold font-mono text-white tabular-nums">
                {vaultState ? vaultState.totalUnsealedCount : 0}
              </div>
            </div>

            <div className="bg-zinc-900/70 border border-zinc-800 rounded-lg p-5">
              <div className="text-xs text-zinc-400">Total Original Volume</div>
              <div className="mt-1.5 text-2xl font-bold font-mono text-white tabular-nums">
                {vaultState ? formatBytes(vaultState.totalOriginalBytes) : "0 B"}
              </div>
            </div>

            <div className="bg-zinc-900/70 border border-zinc-800 rounded-lg p-5">
              <div className="text-xs text-zinc-400">Net Compression Saved</div>
              <div className="mt-1.5 text-2xl font-bold font-mono text-white tabular-nums">
                {vaultState ? formatBytes(vaultState.totalBytesSaved) : "0 B"}
              </div>
            </div>
          </div>
        </section>

        {/* Interactive Seal & Unseal Workbench */}
        <section id="workbench" className="max-w-7xl mx-auto px-6 py-10">
          <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
            <div>
              <h2 className="text-2xl font-bold tracking-tight text-white">
                Seal &amp; Unseal Workbench
              </h2>
              <p className="mt-1 text-sm text-zinc-400">
                Compress and encrypt any file into a .shavault bundle and 64-character SHA-256 key, then unpack and verify bit-exact parity.
              </p>
            </div>
            <div className="text-xs font-mono text-zinc-400 tabular-nums">
              {maxFileMb} MB Max File · {maxVaultEntries}-Entry Cache · {rateLimitPerMinute} req/min
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
            {/* COMPRESS & SEAL */}
            <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-6 space-y-5">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <Lock className="w-4 h-4 text-amber-400" />
                  <h3 className="text-base font-semibold text-white">
                    Compress &amp; Seal Attachment
                  </h3>
                </div>
                <span className="text-xs font-mono text-amber-400">zlib + AES-256-GCM</span>
              </div>

              <form onSubmit={handleSealSubmit} className="space-y-4">
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragSealActive(true);
                  }}
                  onDragLeave={() => setDragSealActive(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragSealActive(false);
                    const file = e.dataTransfer.files?.[0];
                    if (file) {
                      selectFileForSeal(file);
                    }
                  }}
                  onClick={() => sealInputRef.current?.click()}
                  className={`border border-dashed rounded-lg p-6 text-center cursor-pointer transition-colors ${
                    dragSealActive
                      ? "border-amber-400 bg-amber-400/5"
                      : "border-zinc-700 hover:border-zinc-500 bg-zinc-950/60"
                  }`}
                >
                  <input
                    ref={sealInputRef}
                    type="file"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) {
                        selectFileForSeal(file);
                      }
                    }}
                    className="hidden"
                  />
                  <Upload className="w-6 h-6 text-zinc-400 mx-auto mb-2" />
                  {selectedFile ? (
                    <div className="space-y-1">
                      <div className="text-sm font-semibold text-white font-mono truncate">
                        {selectedFile.name}
                      </div>
                      <div className="text-xs text-zinc-400 font-mono tabular-nums">
                        {formatBytes(selectedFile.size)} · {selectedFile.type || "application/octet-stream"}
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-1">
                      <div className="text-sm font-medium text-zinc-200">
                        Drop any file here or click to attach
                      </div>
                      <div className="text-xs text-zinc-500">
                        Supports PDF, images, archives, code, documents, or raw binary up to {maxFileMb} MB
                      </div>
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-between gap-3 text-xs">
                  <button
                    type="button"
                    onClick={handleLoadSampleFile}
                    className="text-amber-400 hover:text-amber-300 underline-offset-2 hover:underline"
                  >
                    Load sample attachment (sample_payload.txt)
                  </button>
                  {selectedFile && (
                    <button
                      type="button"
                      onClick={() => setSelectedFile(null)}
                      className="text-zinc-500 hover:text-zinc-300"
                    >
                      Clear
                    </button>
                  )}
                </div>

                <div>
                  <label htmlFor="seal-pass" className="block text-xs font-medium text-zinc-400 mb-1.5">
                    Optional Passphrase (adds PBKDF2 key-hardening layer)
                  </label>
                  <input
                    id="seal-pass"
                    type="password"
                    value={sealPassphrase}
                    onChange={(e) => setSealPassphrase(e.target.value)}
                    placeholder="Leave blank to seal without a passphrase"
                    className="w-full px-3 py-2 text-sm font-mono bg-zinc-950 border border-zinc-800 rounded-md text-white placeholder:text-zinc-600 focus:outline-none focus:border-amber-400"
                  />
                </div>

                {sealError && (
                  <div className="text-xs text-rose-300 bg-rose-950/60 border border-rose-800 rounded-md px-3 py-2">
                    {sealError}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={sealing || !selectedFile}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-zinc-950 bg-amber-400 rounded-md hover:bg-amber-300 disabled:opacity-40 transition-colors"
                >
                  <FileArchive className="w-4 h-4" />
                  {sealing ? "Compressing & Sealing..." : "Compress & Seal into SHA Key"}
                </button>
              </form>

              {sealResult && (
                <div className="pt-4 border-t border-zinc-800 space-y-4">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-emerald-400">
                      ● Sealed &amp; Compressed ({sealResult.entry.savingsPercent}% size reduction)
                    </span>
                    <span className="font-mono text-zinc-400 tabular-nums">
                      {formatBytes(sealResult.entry.originalBytes)} →{" "}
                      {formatBytes(sealResult.entry.compressedBytes)}
                    </span>
                  </div>

                  <div className="bg-zinc-950 border border-zinc-800 rounded-md p-3 space-y-2">
                    <div className="flex items-center justify-between text-xs text-zinc-400">
                      <span>Singular SHA-256 Vault Key</span>
                      <button
                        type="button"
                        onClick={handleCopyKey}
                        className="inline-flex items-center gap-1 text-amber-400 hover:text-amber-300"
                      >
                        {copiedKey ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                        {copiedKey ? "Copied" : "Copy Key"}
                      </button>
                    </div>
                    <div className="font-mono text-xs text-white break-all select-all">
                      {sealResult.entry.vaultKey}
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        triggerTextDownload(
                          sealResult.shavaultContainer,
                          `${sealResult.entry.filename}.shavault`
                        )
                      }
                      className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-zinc-800 rounded-md hover:bg-zinc-700 whitespace-nowrap"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Download .shavault
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setUnsealKeyInput(sealResult.entry.vaultKey);
                        setUnsealContainerText(null);
                        setUnsealContainerName(null);
                        setUnsealPassphrase(sealPassphrase);
                      }}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-amber-300 border border-zinc-700 rounded-md hover:border-amber-400 whitespace-nowrap"
                    >
                      Send Key to Unseal
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* UNSEAL & VERIFY */}
            <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-6 space-y-5">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <Unlock className="w-4 h-4 text-emerald-400" />
                  <h3 className="text-base font-semibold text-white">
                    Unseal &amp; Decrypt Original
                  </h3>
                </div>
                <span className="text-xs font-mono text-emerald-400">HMAC + SHA-256 Check</span>
              </div>

              <form onSubmit={handleUnsealSubmit} className="space-y-4">
                <div>
                  <label htmlFor="unseal-key" className="block text-xs font-medium text-zinc-400 mb-1.5">
                    Paste 64-Character SHA-256 Vault Key
                  </label>
                  <div className="relative">
                    <KeyRound className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="unseal-key"
                      type="text"
                      value={unsealKeyInput}
                      onChange={(e) => {
                        setUnsealKeyInput(e.target.value);
                        setUnsealContainerText(null);
                        setUnsealContainerName(null);
                      }}
                      placeholder="64-character hex SHA-256 vault key..."
                      className="w-full pl-9 pr-3 py-2 text-xs font-mono bg-zinc-950 border border-zinc-800 rounded-md text-white placeholder:text-zinc-600 focus:outline-none focus:border-emerald-400"
                    />
                  </div>
                </div>

                {/* Or drop .shavault container */}
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragUnsealActive(true);
                  }}
                  onDragLeave={() => setDragUnsealActive(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragUnsealActive(false);
                    const file = e.dataTransfer.files?.[0];
                    if (file) handleContainerFile(file);
                  }}
                  onClick={() => unsealFileRef.current?.click()}
                  className={`border border-dashed rounded-lg px-4 py-3 text-center cursor-pointer transition-colors ${
                    dragUnsealActive
                      ? "border-emerald-400 bg-emerald-400/5"
                      : "border-zinc-700 hover:border-zinc-500 bg-zinc-950/60"
                  }`}
                >
                  <input
                    ref={unsealFileRef}
                    type="file"
                    accept=".shavault,.json"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) handleContainerFile(file);
                    }}
                    className="hidden"
                  />
                  {unsealContainerName ? (
                    <div className="text-xs font-mono text-emerald-400">
                      Loaded container: {unsealContainerName}
                    </div>
                  ) : (
                    <div className="text-xs text-zinc-400">
                      Or drop a downloaded <span className="font-mono text-zinc-200">.shavault</span> file here to verify &amp; unpack
                    </div>
                  )}
                </div>

                <div>
                  <label htmlFor="unseal-pass" className="block text-xs font-medium text-zinc-400 mb-1.5">
                    Passphrase (required only if sealed with a PIN)
                  </label>
                  <input
                    id="unseal-pass"
                    type="password"
                    value={unsealPassphrase}
                    onChange={(e) => setUnsealPassphrase(e.target.value)}
                    placeholder="Enter PIN if locked"
                    className="w-full px-3 py-2 text-sm font-mono bg-zinc-950 border border-zinc-800 rounded-md text-white placeholder:text-zinc-600 focus:outline-none focus:border-emerald-400"
                  />
                </div>

                {unsealError && (
                  <div className="text-xs text-rose-300 bg-rose-950/60 border border-rose-800 rounded-md px-3 py-2">
                    {unsealError}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={unsealing}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-zinc-950 bg-emerald-400 rounded-md hover:bg-emerald-300 disabled:opacity-40 transition-colors"
                >
                  <ShieldCheck className="w-4 h-4" />
                  {unsealing ? "Verifying Seal & Inflating..." : "Unseal & Restore Original File"}
                </button>
              </form>

              {unsealResult && (
                <div className="pt-4 border-t border-zinc-800 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-emerald-400">
                      {unsealResult.bitExactMatch
                        ? "● Bit-Exact SHA-256 Match Verified"
                        : "✖ Checksum Mismatch"}
                    </span>
                    <span className="font-mono text-zinc-400 tabular-nums">
                      Restored {formatBytes(unsealResult.originalBytes)}
                    </span>
                  </div>

                  <div className="bg-zinc-950 border border-zinc-800 rounded-md p-3 text-xs font-mono space-y-1">
                    <div className="text-white font-semibold">{unsealResult.filename}</div>
                    <div className="text-zinc-500 break-all">
                      SHA-256: {unsealResult.verifiedSha256}
                    </div>
                  </div>

                  {isPreviewableImage && (
                    <div className="rounded-md overflow-hidden border border-zinc-800 bg-zinc-950 p-2">
                      <img
                        src={`data:${unsealResult.mimeType};base64,${unsealResult.dataBase64}`}
                        alt={unsealResult.filename}
                        className="max-h-48 mx-auto object-contain rounded"
                      />
                    </div>
                  )}

                  {unsealResult.textPreview !== null && (
                    <pre className="bg-zinc-950 border border-zinc-800 rounded-md p-3 text-[11px] font-mono text-zinc-200 max-h-44 overflow-y-auto whitespace-pre-wrap">
                      {unsealResult.textPreview}
                    </pre>
                  )}

                  <button
                    type="button"
                    onClick={() =>
                      triggerBase64Download(
                        unsealResult.dataBase64,
                        unsealResult.filename,
                        unsealResult.mimeType
                      )
                    }
                    className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-zinc-800 rounded-md hover:bg-zinc-700"
                  >
                    <Download className="w-4 h-4" />
                    Download Restored {unsealResult.filename}
                  </button>
                </div>
              )}
            </div>
          </div>
        </section>

        {/* Architecture Section (Asymmetric Bento with Human Editorial Numbering) */}
        <section id="how-it-works" className="max-w-7xl mx-auto px-6 py-10 border-t border-zinc-900">
          <div className="mb-6">
            <h2 className="text-2xl font-bold tracking-tight text-white">
              How the Pipeline Works
            </h2>
            <p className="mt-1 text-sm text-zinc-400">
              Four cryptographic stages combining lossless compression, authenticated encryption, HMAC signing, and content-addressed SHA-256 verification.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            <div className="md:col-span-2 bg-zinc-900/60 border border-zinc-800 rounded-xl p-6">
              <div className="text-xs font-mono text-amber-400">01. Deflate Compression Before Ciphertext</div>
              <h3 className="mt-2 text-lg font-semibold text-white">
                Maximum entropy reduction prior to encryption
              </h3>
              <p className="mt-2 text-sm text-zinc-400 leading-relaxed">
                Encrypted bytes are high-entropy and incompressible. Cryptographic Compression Tool compresses any attached binary or text payload with zlib level-9 deflate first, measuring exact byte reduction before sealing the stream.
              </p>
            </div>

            <div className="bg-zinc-900/60 border border-zinc-800 rounded-xl p-6">
              <div className="text-xs font-mono text-amber-400">02. HKDF-SHA256 Key Derivation</div>
              <h3 className="mt-2 text-lg font-semibold text-white">
                Per-payload AES-256-GCM keys
              </h3>
              <p className="mt-2 text-sm text-zinc-400 leading-relaxed">
                Each attachment derives a distinct AES-256-GCM encryption key using HKDF-SHA256, a random salt, and optional PBKDF2 passphrase hardening.
              </p>
            </div>

            <div className="bg-zinc-900/60 border border-zinc-800 rounded-xl p-6">
              <div className="text-xs font-mono text-amber-400">03. Singular SHA-256 Handle</div>
              <h3 className="mt-2 text-lg font-semibold text-white">
                HMAC-signed container seal
              </h3>
              <p className="mt-2 text-sm text-zinc-400 leading-relaxed">
                Every .shavault container carries an HMAC-SHA256 signature and authenticated AAD metadata binding filename and original checksum.
              </p>
            </div>

            <div className="md:col-span-2 bg-zinc-900/60 border border-zinc-800 rounded-xl p-6">
              <div className="text-xs font-mono text-amber-400">04. Open MIT Round-Trip Verification</div>
              <h3 className="mt-2 text-lg font-semibold text-white">
                Seal once, restore bit-exact output anytime
              </h3>
              <p className="mt-2 text-sm text-zinc-400 leading-relaxed">
                Sealing issues a 64-character SHA-256 key and downloadable .shavault bundle with zero usage limits or paywalls. Unsealing validates the HMAC, unwraps AES-256-GCM, inflates the original bytes, and confirms an exact SHA-256 checksum match.
              </p>
            </div>
          </div>
        </section>

        {/* Live Vault Ledger */}
        <section id="ledger" className="max-w-7xl mx-auto px-6 py-10 border-t border-zinc-900">
          <div className="flex flex-wrap items-center justify-between gap-4 mb-5">
            <div>
              <h2 className="text-xl font-bold tracking-tight text-white">
                Active Vault Ledger
              </h2>
              <p className="text-xs text-zinc-400">
                Select any sealed entry to populate the Unseal panel with its SHA-256 Vault Key.
              </p>
            </div>
          </div>

          <div className="bg-zinc-900 border border-zinc-800 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-zinc-800 bg-zinc-950 text-xs font-medium text-zinc-400">
                    <th className="py-3 px-4">Filename</th>
                    <th className="py-3 px-4">Singular SHA-256 Key</th>
                    <th className="py-3 px-4 text-right">Original</th>
                    <th className="py-3 px-4 text-right">Compressed</th>
                    <th className="py-3 px-4 text-right">Saved</th>
                    <th className="py-3 px-4 text-right">Unseals</th>
                    <th className="py-3 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/70">
                  {!vaultState || vaultState.entries.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-8 px-4 text-center text-xs text-zinc-500">
                        No attachments sealed yet. Drop any file into the Seal panel above to generate your first SHA-256 Vault Key.
                      </td>
                    </tr>
                  ) : (
                    vaultState.entries.map((entry) => (
                      <tr key={entry.vaultKey} className="hover:bg-zinc-800/40">
                        <td className="py-3 px-4 font-medium text-white">
                          {entry.filename}
                          {entry.requiresPassphrase && (
                            <span className="ml-2 text-xs text-amber-400 font-mono">PIN</span>
                          )}
                        </td>
                        <td className="py-3 px-4 font-mono text-xs text-zinc-400">
                          {entry.vaultKey.slice(0, 18)}...{entry.vaultKey.slice(-8)}
                        </td>
                        <td className="py-3 px-4 font-mono text-xs text-zinc-300 text-right tabular-nums">
                          {formatBytes(entry.originalBytes)}
                        </td>
                        <td className="py-3 px-4 font-mono text-xs text-zinc-300 text-right tabular-nums">
                          {formatBytes(entry.compressedBytes)}
                        </td>
                        <td className="py-3 px-4 font-mono text-xs text-emerald-400 text-right tabular-nums">
                          {entry.savingsPercent}%
                        </td>
                        <td className="py-3 px-4 font-mono text-xs text-zinc-300 text-right tabular-nums">
                          {entry.unsealCount}
                        </td>
                        <td className="py-3 px-4 text-right">
                          <button
                            type="button"
                            onClick={() => {
                              setUnsealKeyInput(entry.vaultKey);
                              setUnsealContainerText(null);
                              setUnsealContainerName(null);
                              document.getElementById("workbench")?.scrollIntoView({ behavior: "smooth" });
                            }}
                            className="text-xs font-medium text-amber-400 hover:text-amber-300 whitespace-nowrap"
                          >
                            Load Key
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-zinc-900 py-6 px-6">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-4 text-xs text-zinc-500">
          <span className="font-semibold text-zinc-300">Cryptographic Compression Tool</span>
          <span>MIT License · Free Compression &amp; Authenticated Encryption Utility</span>
        </div>
      </footer>
    </div>
  );
}
