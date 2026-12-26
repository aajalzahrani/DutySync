"use strict";

const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");

const DEFAULT_TIMEOUT_MS = 60000;
const MAX_CAPTURE_CHARS = 16000;
const MAX_TOTAL_OUTPUT_BYTES = 20 * 1024 * 1024;

class PersonnelPdfRasterError extends Error {
  constructor(code, message, details = {}) {
    super(message || code);
    this.name = "PersonnelPdfRasterError";
    this.code = code;
    Object.assign(this, details);
  }
}

function boundedAppend(current, chunk) {
  return `${current}${String(chunk || "")}`.slice(-MAX_CAPTURE_CHARS);
}

function parseWorkerFailure(stderr) {
  const lines = String(stderr || "").trim().split(/\r?\n/).reverse();
  for (const line of lines) {
    try {
      const parsed = JSON.parse(line);
      if (parsed && typeof parsed.code === "string") return parsed;
    } catch {
      // Native/runtime diagnostics may precede the worker's structured error.
    }
  }
  return null;
}

function runWorker({ workerPath, inputPath, outputPath, maxPages, scale, timeoutMs }) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [workerPath, inputPath, outputPath, String(maxPages), String(scale)], {
      cwd: __dirname,
      env: { ...process.env, DUTYSYNC_PDF_RENDER_WORKER: "1" },
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      child.kill("SIGKILL");
      reject(new PersonnelPdfRasterError("renderer_timeout", "PDF renderer timed out."));
    }, timeoutMs);
    child.stdout.on("data", (chunk) => { stdout = boundedAppend(stdout, chunk); });
    child.stderr.on("data", (chunk) => { stderr = boundedAppend(stderr, chunk); });
    child.once("error", (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(new PersonnelPdfRasterError("renderer_start_failed", "PDF renderer could not start.", { cause: error }));
    });
    child.once("exit", (code, signal) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (code === 0) {
        resolve({ stdout, stderr });
        return;
      }
      const structured = parseWorkerFailure(stderr);
      if (structured) {
        reject(new PersonnelPdfRasterError(structured.code, structured.message || structured.code, { exitCode: code, signal }));
        return;
      }
      reject(new PersonnelPdfRasterError("renderer_crashed", "PDF renderer terminated unexpectedly.", {
        exitCode: code,
        signal: signal || "",
      }));
    });
  });
}

async function readRenderedPages(outputPath) {
  const manifestPath = path.join(outputPath, "manifest.json");
  let manifest;
  try {
    manifest = JSON.parse(await fs.promises.readFile(manifestPath, "utf8"));
  } catch (error) {
    throw new PersonnelPdfRasterError("renderer_output_invalid", "PDF renderer returned invalid output.", { cause: error });
  }
  const listed = Array.isArray(manifest.pages) ? manifest.pages : [];
  if (!listed.length || Number(manifest.pageCount || 0) !== listed.length) {
    throw new PersonnelPdfRasterError("renderer_output_invalid", "PDF renderer returned no pages.");
  }
  let totalBytes = 0;
  const previewPages = [];
  for (let index = 0; index < listed.length; index += 1) {
    const entry = listed[index] || {};
    const expectedName = `page-${String(index + 1).padStart(2, "0")}.jpg`;
    if (entry.fileName !== expectedName) throw new PersonnelPdfRasterError("renderer_output_invalid", "PDF renderer returned an unexpected page name.");
    const buffer = await fs.promises.readFile(path.join(outputPath, expectedName));
    totalBytes += buffer.length;
    if (totalBytes > MAX_TOTAL_OUTPUT_BYTES || buffer.subarray(0, 2).toString("hex") !== "ffd8") {
      throw new PersonnelPdfRasterError("renderer_output_invalid", "PDF renderer returned an invalid page image.");
    }
    previewPages.push({
      buffer,
      width: Number(entry.width || 0),
      height: Number(entry.height || 0),
      contentType: "image/jpeg",
    });
  }
  return { pageCount: previewPages.length, previewPages };
}

async function renderPdfPagesIsolated({
  buffer,
  maxPages = 5,
  scale = 1.35,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  workerPath = path.join(__dirname, "personnelPdfRenderWorker.js"),
} = {}) {
  if (!Buffer.isBuffer(buffer) || !buffer.length) throw new PersonnelPdfRasterError("invalid_pdf_buffer", "PDF data is missing.");
  if (/\/Encrypt\b/.test(buffer.toString("latin1"))) throw new PersonnelPdfRasterError("pdf_password_protected", "Password-protected PDFs are not supported.");
  const safeMaxPages = Math.max(1, Math.min(5, Number(maxPages || 5)));
  const safeScale = Math.max(0.75, Math.min(2, Number(scale || 1.35)));
  const safeTimeout = Math.max(5000, Math.min(120000, Number(timeoutMs || DEFAULT_TIMEOUT_MS)));
  const tempRoot = await fs.promises.mkdtemp(path.join(os.tmpdir(), `dutysync-pdf-${crypto.randomUUID()}-`));
  const inputPath = path.join(tempRoot, "source.pdf");
  const outputPath = path.join(tempRoot, "pages");
  try {
    await fs.promises.mkdir(outputPath, { recursive: true });
    await fs.promises.writeFile(inputPath, buffer, { flag: "wx" });
    await runWorker({ workerPath, inputPath, outputPath, maxPages: safeMaxPages, scale: safeScale, timeoutMs: safeTimeout });
    return await readRenderedPages(outputPath);
  } finally {
    await fs.promises.rm(tempRoot, { recursive: true, force: true }).catch(() => null);
  }
}

module.exports = {
  PersonnelPdfRasterError,
  renderPdfPagesIsolated,
};
