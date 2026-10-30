"use strict";
const { replaceAsciiControls } = require("./shared/asciiControls");

const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");
const { renderPdfPagesIsolated } = require("./personnelPdfRasterizer");

const MAX_QR_VALUES = 8;
const MAX_SCAN_PAGES = 5;
const MAX_IMAGE_BYTES = 12 * 1024 * 1024;
const MAX_TOTAL_IMAGE_BYTES = 24 * 1024 * 1024;
const DEFAULT_TIMEOUT_MS = 60000;
const MAX_CAPTURE_CHARS = 16000;

class PersonnelQrDecodeError extends Error {
  constructor(code, message, details = {}) {
    super(message || code);
    this.name = "PersonnelQrDecodeError";
    this.code = code;
    Object.assign(this, details);
  }
}

function cleanQrValue(value) {
  return replaceAsciiControls(String(value == null ? "" : value).normalize("NFKC"), "", true).trim().slice(0, 2000);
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
      // Native diagnostics can precede the structured worker error.
    }
  }
  return null;
}

function runWorker({ workerPath, inputPath, outputPath, timeoutMs }) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [workerPath, inputPath, outputPath], {
      cwd: __dirname,
      env: { ...process.env, DUTYSYNC_QR_DECODE_WORKER: "1" },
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
      reject(new PersonnelQrDecodeError("qr_decoder_timeout", "QR decoding timed out."));
    }, timeoutMs);
    child.stdout.on("data", (chunk) => { stdout = boundedAppend(stdout, chunk); });
    child.stderr.on("data", (chunk) => { stderr = boundedAppend(stderr, chunk); });
    child.once("error", (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(new PersonnelQrDecodeError("qr_decoder_start_failed", "QR decoder could not start.", { cause: error }));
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
      reject(new PersonnelQrDecodeError(structured?.code || "qr_decoder_crashed", structured?.message || "QR decoder terminated unexpectedly.", { exitCode: code, signal: signal || "" }));
    });
  });
}

async function decodeQrValuesFromImages(images, {
  timeoutMs = DEFAULT_TIMEOUT_MS,
  workerPath = path.join(__dirname, "personnelQrDecodeWorker.js"),
} = {}) {
  const selected = (Array.isArray(images) ? images : []).filter((page) => Buffer.isBuffer(page?.buffer) && page.buffer.length).slice(0, MAX_SCAN_PAGES);
  if (!selected.length) return [];
  let totalBytes = 0;
  for (const page of selected) {
    totalBytes += page.buffer.length;
    if (page.buffer.length > MAX_IMAGE_BYTES || totalBytes > MAX_TOTAL_IMAGE_BYTES) throw new PersonnelQrDecodeError("qr_image_limit_exceeded", "QR source image exceeds the supported size.");
  }
  const safeTimeout = Math.max(5000, Math.min(120000, Number(timeoutMs || DEFAULT_TIMEOUT_MS)));
  const tempRoot = await fs.promises.mkdtemp(path.join(os.tmpdir(), `dutysync-qr-${crypto.randomUUID()}-`));
  const inputPath = path.join(tempRoot, "input.json");
  const outputPath = path.join(tempRoot, "output.json");
  try {
    const files = [];
    for (let index = 0; index < selected.length; index += 1) {
      const fileName = `image-${String(index + 1).padStart(2, "0")}.bin`;
      await fs.promises.writeFile(path.join(tempRoot, fileName), selected[index].buffer, { flag: "wx" });
      files.push(fileName);
    }
    await fs.promises.writeFile(inputPath, JSON.stringify({ schemaVersion: 1, files }), { flag: "wx" });
    await runWorker({ workerPath, inputPath, outputPath, timeoutMs: safeTimeout });
    const result = JSON.parse(await fs.promises.readFile(outputPath, "utf8"));
    return Array.from(new Set((Array.isArray(result?.values) ? result.values : []).map(cleanQrValue).filter(Boolean))).slice(0, MAX_QR_VALUES);
  } catch (error) {
    if (error instanceof PersonnelQrDecodeError) throw error;
    throw new PersonnelQrDecodeError("qr_decoder_output_invalid", "QR decoder returned invalid output.", { cause: error });
  } finally {
    await fs.promises.rm(tempRoot, { recursive: true, force: true }).catch(() => null);
  }
}

async function decodeSubmissionQrValues({ buffer, detectedFamily, previewPages, rasterProvider = renderPdfPagesIsolated, maxPages = 5, decoderProvider = decodeQrValuesFromImages } = {}) {
  if (!Buffer.isBuffer(buffer) || !buffer.length) return [];
  const family = String(detectedFamily || "").toLowerCase();
  let images = Array.isArray(previewPages) && previewPages.length ? previewPages : [];
  if (family === "pdf" && !images.length) {
    const rendered = await rasterProvider({ buffer, maxPages: Math.max(1, Math.min(5, Number(maxPages || 5))), scale: 2 });
    images = Array.isArray(rendered?.previewPages) ? rendered.previewPages : [];
  } else if (family !== "pdf" && !images.length) {
    images = [{ buffer, contentType: "image" }];
  }
  return decoderProvider(images);
}

module.exports = {
  PersonnelQrDecodeError,
  cleanQrValue,
  decodeQrValuesFromImages,
  decodeSubmissionQrValues,
};
