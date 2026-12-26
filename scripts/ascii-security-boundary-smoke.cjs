'use strict';
const assert = require('node:assert/strict');
const { hasAsciiControl, replaceAsciiControls, stripAnsiSgr } = require('../functions/shared/asciiControls');

let assertions = 0;
for (let code = 0; code <= 65535; code += 1) {
  const character = String.fromCharCode(code);
  assert.equal(hasAsciiControl(character), code < 32);
  assert.equal(hasAsciiControl(character, true), code < 32 || code === 127);
  assert.equal(replaceAsciiControls(character), code < 32 ? '' : character);
  assert.equal(replaceAsciiControls(character, '_', true), code < 32 || code === 127 ? '_' : character);
  assertions += 4;
}
const escape = String.fromCharCode(27);
for (const [input, expected] of [
  [`${escape}[31mdenied${escape}[0m`, 'denied'],
  [`a${escape}[m${escape}[1;32mb`, 'ab'],
  [`a${escape}[2Jb`, `a${escape}[2Jb`],
  [`a${escape}[31`, `a${escape}[31`],
  [`a${escape}[1:2mb`, `a${escape}[1:2mb`],
  [`a${escape}${escape}[31mb`, `a${escape}b`],
  ['عربي 😀 text', 'عربي 😀 text'],
]) { assert.equal(stripAnsiSgr(input), expected); assertions += 1; }
const unicode = 'عربي 😀 A\tB\nC' + String.fromCharCode(127);
assert.equal(replaceAsciiControls(unicode, '', true), 'عربي 😀 ABC');
assert.equal(replaceAsciiControls(unicode, '_'), 'عربي 😀 A_B_C' + String.fromCharCode(127));
assertions += 2;
console.log(JSON.stringify({ status: 'PASS', tests: 10, assertions, utf16CodeUnits: 65536, securityBoundary: 'ASCII 0..31; DEL opt-in; non-control units unchanged' }));
