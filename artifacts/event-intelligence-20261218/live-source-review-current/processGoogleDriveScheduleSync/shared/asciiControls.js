"use strict";

// Keep the ASCII security boundary explicit. These functions operate on UTF-16
// code units and preserve every non-control unit, including surrogate pairs.
function hasAsciiControl(value, includeDelete = false) {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code < 32 || (includeDelete && code === 127)) return true;
  }
  return false;
}

function replaceAsciiControls(value, replacement = "", includeDelete = false) {
  let result = "";
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    result += code < 32 || (includeDelete && code === 127) ? replacement : value[index];
  }
  return result;
}

// The release CLI emits SGR color sequences. Do not remove unrelated terminal
// escapes: preserve the old formatter's exact ESC [ digits/semicolons m grammar.
function stripAnsiSgr(value) {
  let result = "";
  for (let index = 0; index < value.length; index += 1) {
    if (value.charCodeAt(index) === 27 && value[index + 1] === "[") {
      let end = index + 2;
      while (end < value.length && ((value.charCodeAt(end) >= 48 && value.charCodeAt(end) <= 57) || value[end] === ";")) end += 1;
      if (value[end] === "m") { index = end; continue; }
    }
    result += value[index];
  }
  return result;
}

module.exports = { hasAsciiControl, replaceAsciiControls, stripAnsiSgr };
