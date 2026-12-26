"use strict";

const fs = require("fs");
const path = require("path");

function workerError(code, message) {
  const error = new Error(message || code);
  error.code = code;
  return error;
}

function canvasFactory(canvasRuntime) {
  return {
    create(width, height) {
      if (!(width > 0 && height > 0)) throw workerError("renderer_output_invalid", "Invalid PDF page dimensions.");
      const canvas = canvasRuntime.createCanvas(Math.ceil(width), Math.ceil(height));
      return { canvas, context: canvas.getContext("2d") };
    },
    reset(target, width, height) {
      target.canvas.width = Math.ceil(width);
      target.canvas.height = Math.ceil(height);
    },
    destroy(target) {
      target.canvas.width = 0;
      target.canvas.height = 0;
      target.canvas = null;
      target.context = null;
    },
  };
}

async function render() {
  if (process.env.DUTYSYNC_PDF_RENDER_WORKER !== "1") throw workerError("renderer_start_failed", "Renderer must run through the isolated coordinator.");
  const [inputPath, outputPath, maxPagesRaw, scaleRaw] = process.argv.slice(2);
  const maxPages = Math.max(1, Math.min(5, Number(maxPagesRaw || 5)));
  const scale = Math.max(0.75, Math.min(2, Number(scaleRaw || 1.35)));
  const buffer = await fs.promises.readFile(inputPath);
  if (!buffer.length || buffer.subarray(0, 5).toString("latin1") !== "%PDF-") throw workerError("pdf_corrupt", "The stored document is not a valid PDF.");
  if (/\/Encrypt\b/.test(buffer.toString("latin1"))) throw workerError("pdf_password_protected", "Password-protected PDFs are not supported.");

  const canvasRuntime = require("@napi-rs/canvas");
  if (typeof global.DOMMatrix === "undefined" && canvasRuntime.DOMMatrix) global.DOMMatrix = canvasRuntime.DOMMatrix;
  if (typeof global.ImageData === "undefined" && canvasRuntime.ImageData) global.ImageData = canvasRuntime.ImageData;
  if (typeof global.Path2D === "undefined" && canvasRuntime.Path2D) global.Path2D = canvasRuntime.Path2D;
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const loadingTask = pdfjs.getDocument({
    data: new Uint8Array(buffer),
    disableFontFace: true,
    isEvalSupported: false,
    useSystemFonts: true,
  });
  let document;
  try {
    document = await loadingTask.promise;
    const pageCount = Number(document.numPages || 0);
    if (!pageCount) throw workerError("pdf_corrupt", "The PDF has no pages.");
    if (pageCount > maxPages) throw workerError("pdf_page_limit_exceeded", "The PDF exceeds the allowed page count.");
    const manifest = { schemaVersion: 1, pageCount, pages: [] };
    for (let pageNumber = 1; pageNumber <= pageCount; pageNumber += 1) {
      const page = await document.getPage(pageNumber);
      const viewport = page.getViewport({ scale });
      const factory = canvasFactory(canvasRuntime);
      const target = factory.create(viewport.width, viewport.height);
      try {
        await page.render({ canvasContext: target.context, viewport, canvasFactory: factory }).promise;
        const fileName = `page-${String(pageNumber).padStart(2, "0")}.jpg`;
        await fs.promises.writeFile(path.join(outputPath, fileName), target.canvas.toBuffer("image/jpeg"), { flag: "wx" });
        manifest.pages.push({ fileName, width: Math.ceil(viewport.width), height: Math.ceil(viewport.height) });
      } finally {
        factory.destroy(target);
        if (typeof page.cleanup === "function") page.cleanup();
      }
    }
    await fs.promises.writeFile(path.join(outputPath, "manifest.json"), JSON.stringify(manifest), { flag: "wx" });
  } catch (error) {
    const message = String(error?.message || "");
    if (String(error?.name || "").toLowerCase().includes("password") || /password/i.test(message)) throw workerError("pdf_password_protected", "Password-protected PDFs are not supported.");
    if (error?.code) throw error;
    throw workerError("pdf_corrupt", "The PDF could not be rendered.");
  } finally {
    if (document && typeof document.cleanup === "function") {
      try { document.cleanup(); } catch { /* best-effort cleanup */ }
    }
    if (loadingTask && typeof loadingTask.destroy === "function") {
      try { await loadingTask.destroy(); } catch { /* best-effort cleanup */ }
    }
  }
}

render().catch((error) => {
  process.stderr.write(`${JSON.stringify({ code: String(error?.code || "renderer_failed"), message: String(error?.message || "PDF rendering failed.") })}\n`);
  process.exitCode = 2;
});
