"use strict";
const { replaceAsciiControls } = require("./shared/asciiControls");

const fs = require("fs");
const path = require("path");

const MAX_FILES = 5;
const MAX_IMAGE_BYTES = 12 * 1024 * 1024;
const MAX_VALUES = 8;
const MAX_SIDE = 3000;
const MAX_PIXELS = 9_000_000;

function workerError(code, message) {
  const error = new Error(message || code);
  error.code = code;
  return error;
}

function cleanQrValue(value) {
  return replaceAsciiControls(String(value == null ? "" : value).normalize("NFKC"), "", true).trim().slice(0, 2000);
}

function safeFilePath(root, fileName) {
  if (!/^image-\d{2}\.bin$/.test(String(fileName || ""))) throw workerError("qr_decoder_input_invalid", "QR input name is invalid.");
  const resolved = path.resolve(root, fileName);
  if (path.dirname(resolved) !== path.resolve(root)) throw workerError("qr_decoder_input_invalid", "QR input path is invalid.");
  return resolved;
}

function scaledDimensions(width, height, desiredScale) {
  const sideScale = MAX_SIDE / Math.max(width, height);
  const pixelScale = Math.sqrt(MAX_PIXELS / (width * height));
  const scale = Math.max(1, Math.min(desiredScale, sideScale, pixelScale));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

function scanCandidate(canvasRuntime, jsQR, image, region) {
  const sourceWidth = Number(image.width || 0);
  const sourceHeight = Number(image.height || 0);
  const sx = Math.max(0, Math.round(region.x * sourceWidth));
  const sy = Math.max(0, Math.round(region.y * sourceHeight));
  const sw = Math.max(1, Math.min(sourceWidth - sx, Math.round(region.width * sourceWidth)));
  const sh = Math.max(1, Math.min(sourceHeight - sy, Math.round(region.height * sourceHeight)));
  const desiredScale = Math.max(1, Math.min(3, 1200 / Math.max(1, Math.min(sw, sh))));
  const size = scaledDimensions(sw, sh, desiredScale);
  const canvas = canvasRuntime.createCanvas(size.width, size.height);
  const context = canvas.getContext("2d");
  context.imageSmoothingEnabled = false;
  context.drawImage(image, sx, sy, sw, sh, 0, 0, size.width, size.height);
  const imageData = context.getImageData(0, 0, size.width, size.height);
  const result = jsQR(imageData.data, imageData.width, imageData.height, { inversionAttempts: "attemptBoth" });
  canvas.width = 0;
  canvas.height = 0;
  return cleanQrValue(result?.data);
}

function scanRegions() {
  const regions = [{ x: 0, y: 0, width: 1, height: 1 }];
  for (const grid of [4, 5]) {
    const overlap = 0.1;
    for (let row = 0; row < grid; row += 1) {
      for (let column = 0; column < grid; column += 1) {
        const baseX = column / grid;
        const baseY = row / grid;
        const x = Math.max(0, baseX - overlap / 2);
        const y = Math.max(0, baseY - overlap / 2);
        const right = Math.min(1, (column + 1) / grid + overlap / 2);
        const bottom = Math.min(1, (row + 1) / grid + overlap / 2);
        regions.push({ x, y, width: right - x, height: bottom - y });
      }
    }
  }
  return regions;
}

async function decodeImage(buffer, values) {
  const canvasRuntime = require("@napi-rs/canvas");
  const jsQR = require("jsqr");
  const image = await canvasRuntime.loadImage(buffer);
  if (!(Number(image.width) > 0 && Number(image.height) > 0)) throw workerError("qr_image_invalid", "QR source image is invalid.");
  for (const region of scanRegions()) {
    const value = scanCandidate(canvasRuntime, jsQR, image, region);
    if (value && !values.includes(value)) values.push(value);
    if (values.length >= MAX_VALUES) break;
  }
}

async function run() {
  if (process.env.DUTYSYNC_QR_DECODE_WORKER !== "1") throw workerError("qr_decoder_start_failed", "QR decoder must run through the isolated coordinator.");
  const [inputPath, outputPath] = process.argv.slice(2);
  const root = path.dirname(path.resolve(inputPath));
  const input = JSON.parse(await fs.promises.readFile(inputPath, "utf8"));
  const files = Array.isArray(input?.files) ? input.files : [];
  if (input?.schemaVersion !== 1 || !files.length || files.length > MAX_FILES) throw workerError("qr_decoder_input_invalid", "QR decoder input is invalid.");
  const values = [];
  for (const fileName of files) {
    const buffer = await fs.promises.readFile(safeFilePath(root, fileName));
    if (!buffer.length || buffer.length > MAX_IMAGE_BYTES) throw workerError("qr_image_limit_exceeded", "QR source image exceeds the supported size.");
    await decodeImage(buffer, values);
    if (values.length >= MAX_VALUES) break;
  }
  await fs.promises.writeFile(outputPath, JSON.stringify({ schemaVersion: 1, values }), { flag: "wx" });
}

run().catch((error) => {
  process.stderr.write(`${JSON.stringify({ code: String(error?.code || "qr_decoder_failed"), message: String(error?.message || "QR decoding failed.") })}\n`);
  process.exitCode = 2;
});
