#!/usr/bin/env node
"use strict";

const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const APP_ROOT = path.join(ROOT, "app");
const SOURCE_EXTENSIONS = new Set([".js", ".jsx", ".ts", ".tsx"]);

function walk(directory) {
  const result = [];
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    if (["node_modules", "dist", "build"].includes(entry.name)) continue;
    const absolute = path.join(directory, entry.name);
    if (entry.isDirectory()) result.push(...walk(absolute));
    else if (SOURCE_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) result.push(absolute);
  }
  return result;
}

function relative(file) {
  return path.relative(ROOT, file).replace(/\\/g, "/");
}

function lineFor(text, index) {
  return text.slice(0, index).split(/\r?\n/).length;
}

function collectViolations(file, text) {
  const violations = [];
  const addMatches = (label, regex) => {
    for (const match of text.matchAll(regex)) {
      violations.push({ file: relative(file), line: lineFor(text, match.index || 0), label });
    }
  };

  const swapDocExpression = String.raw`doc\s*\([^;]{0,500}?["']swaps["'][^;]{0,500}?\)`;
  const swapCollectionExpression = String.raw`collection\s*\([^;]{0,500}?["']swaps["'][^;]{0,500}?\)`;

  addMatches("updateDoc -> swaps", new RegExp(String.raw`\bupdateDoc\s*\(\s*${swapDocExpression}`, "g"));
  addMatches("setDoc -> swaps", new RegExp(String.raw`\bsetDoc\s*\(\s*${swapDocExpression}`, "g"));
  addMatches("deleteDoc -> swaps", new RegExp(String.raw`\bdeleteDoc\s*\(\s*${swapDocExpression}`, "g"));
  addMatches("addDoc -> swaps", new RegExp(String.raw`\baddDoc\s*\(\s*${swapCollectionExpression}`, "g"));
  addMatches("batch/transaction update -> swaps", new RegExp(String.raw`\.update\s*\(\s*${swapDocExpression}`, "g"));
  addMatches("batch/transaction set -> swaps", new RegExp(String.raw`\.set\s*\(\s*${swapDocExpression}`, "g"));
  addMatches("batch/transaction delete -> swaps", new RegExp(String.raw`\.delete\s*\(\s*${swapDocExpression}`, "g"));

  const swapRefs = new Set();
  for (const match of text.matchAll(new RegExp(String.raw`\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*${swapDocExpression}`, "g"))) {
    swapRefs.add(match[1]);
  }

  const swapCollections = new Set();
  for (const match of text.matchAll(new RegExp(String.raw`\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*${swapCollectionExpression}`, "g"))) {
    swapCollections.add(match[1]);
  }
  for (const collectionName of swapCollections) {
    const refRegex = new RegExp(String.raw`\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*doc\s*\(\s*${collectionName.replace(/[$]/g, "\\$")}(?:\s*,|\s*\))`, "g");
    for (const match of text.matchAll(refRegex)) swapRefs.add(match[1]);
  }

  for (const ref of swapRefs) {
    const escaped = ref.replace(/[$]/g, "\\$");
    const mutations = [
      ["updateDoc(ref) -> swaps", new RegExp(String.raw`\bupdateDoc\s*\(\s*${escaped}\b`, "g")],
      ["setDoc(ref) -> swaps", new RegExp(String.raw`\bsetDoc\s*\(\s*${escaped}\b`, "g")],
      ["deleteDoc(ref) -> swaps", new RegExp(String.raw`\bdeleteDoc\s*\(\s*${escaped}\b`, "g")],
      ["batch/transaction update(ref) -> swaps", new RegExp(String.raw`\.update\s*\(\s*${escaped}\b`, "g")],
      ["batch/transaction set(ref) -> swaps", new RegExp(String.raw`\.set\s*\(\s*${escaped}\b`, "g")],
      ["batch/transaction delete(ref) -> swaps", new RegExp(String.raw`\.delete\s*\(\s*${escaped}\b`, "g")],
    ];
    mutations.forEach(([label, regex]) => addMatches(label, regex));
  }

  return violations;
}

const files = walk(APP_ROOT).sort();
const violations = files.flatMap((file) => collectViolations(file, fs.readFileSync(file, "utf8")));

if (violations.length) {
  console.error("FAIL: direct client mutation of swaps is forbidden. Use Client -> Callable -> Server.");
  violations.forEach((item) => console.error(` - ${item.file}:${item.line} ${item.label}`));
  process.exit(1);
}

console.log(`PASS: client swap write guard (${files.length} app source files scanned, 0 direct swap mutations)`);
