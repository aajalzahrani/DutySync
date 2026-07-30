type Polynomial = number[];

const VERSION = 5;
const SIZE = VERSION * 4 + 17;
const DATA_CODEWORDS = 108;
const ECC_CODEWORDS = 26;

function multiplyPolynomials(left: Polynomial, right: Polynomial): Polynomial {
  const result = new Array(left.length + right.length - 1).fill(0);
  for (let i = 0; i < left.length; i += 1) {
    for (let j = 0; j < right.length; j += 1) result[i + j] ^= gfMultiply(left[i], right[j]);
  }
  return result;
}

function gfMultiply(left: number, right: number) {
  let a = left;
  let b = right;
  let result = 0;
  while (b) {
    if (b & 1) result ^= a;
    b >>= 1;
    a <<= 1;
    if (a & 0x100) a ^= 0x11d;
  }
  return result;
}

function gfPow(power: number) {
  let value = 1;
  for (let index = 0; index < power; index += 1) value = gfMultiply(value, 2);
  return value;
}

function reedSolomon(data: number[]) {
  let generator: Polynomial = [1];
  for (let index = 0; index < ECC_CODEWORDS; index += 1) {
    generator = multiplyPolynomials(generator, [1, gfPow(index)]);
  }
  const message = [...data, ...new Array(ECC_CODEWORDS).fill(0)];
  for (let index = 0; index < data.length; index += 1) {
    const factor = message[index];
    if (!factor) continue;
    for (let offset = 0; offset < generator.length; offset += 1) {
      message[index + offset] ^= gfMultiply(generator[offset], factor);
    }
  }
  return message.slice(data.length);
}

function bitsToBytes(bits: number[]) {
  const bytes: number[] = [];
  for (let index = 0; index < bits.length; index += 8) {
    let value = 0;
    for (let offset = 0; offset < 8; offset += 1) value = (value << 1) | (bits[index + offset] || 0);
    bytes.push(value);
  }
  return bytes;
}

function appendBits(bits: number[], value: number, count: number) {
  for (let shift = count - 1; shift >= 0; shift -= 1) bits.push((value >>> shift) & 1);
}

function encodeData(text: string) {
  const bytes = Array.from(text).map((character) => {
    const value = character.charCodeAt(0);
    if (value > 0x7f) throw new Error('QR payload must use ASCII characters.');
    return value;
  });
  if (bytes.length > 106) throw new Error('QR payload is too long.');
  const bits: number[] = [];
  appendBits(bits, 0b0100, 4);
  appendBits(bits, bytes.length, 8);
  bytes.forEach((value) => appendBits(bits, value, 8));
  const capacity = DATA_CODEWORDS * 8;
  for (let index = 0; index < Math.min(4, capacity - bits.length); index += 1) bits.push(0);
  while (bits.length % 8) bits.push(0);
  const data = bitsToBytes(bits);
  let pad = 0;
  while (data.length < DATA_CODEWORDS) data.push(pad++ % 2 ? 0x11 : 0xec);
  return [...data, ...reedSolomon(data)];
}

function finder(matrix: Array<Array<boolean | null>>, reserved: boolean[][], row: number, column: number) {
  for (let y = -1; y <= 7; y += 1) {
    for (let x = -1; x <= 7; x += 1) {
      const yy = row + y;
      const xx = column + x;
      if (yy < 0 || yy >= SIZE || xx < 0 || xx >= SIZE) continue;
      const dark = y >= 0 && y <= 6 && x >= 0 && x <= 6
        && (y === 0 || y === 6 || x === 0 || x === 6 || (y >= 2 && y <= 4 && x >= 2 && x <= 4));
      matrix[yy][xx] = dark;
      reserved[yy][xx] = true;
    }
  }
}

function alignment(matrix: Array<Array<boolean | null>>, reserved: boolean[][], row: number, column: number) {
  for (let y = -2; y <= 2; y += 1) {
    for (let x = -2; x <= 2; x += 1) {
      matrix[row + y][column + x] = Math.max(Math.abs(x), Math.abs(y)) !== 1;
      reserved[row + y][column + x] = true;
    }
  }
}

function bchFormat(value: number) {
  let data = value << 10;
  const generator = 0x537;
  while ((31 - Math.clz32(data)) >= 10) data ^= generator << ((31 - Math.clz32(data)) - 10);
  return ((value << 10) | data) ^ 0x5412;
}

export function buildEducationalQrMatrix(text: string) {
  const matrix: Array<Array<boolean | null>> = Array.from({ length: SIZE }, () => new Array(SIZE).fill(null));
  const reserved: boolean[][] = Array.from({ length: SIZE }, () => new Array(SIZE).fill(false));
  finder(matrix, reserved, 0, 0);
  finder(matrix, reserved, 0, SIZE - 7);
  finder(matrix, reserved, SIZE - 7, 0);
  [6, 30].forEach((row) => [6, 30].forEach((column) => {
    if (!reserved[row][column]) alignment(matrix, reserved, row, column);
  }));
  for (let index = 8; index < SIZE - 8; index += 1) {
    if (!reserved[6][index]) {
      matrix[6][index] = index % 2 === 0;
      reserved[6][index] = true;
    }
    if (!reserved[index][6]) {
      matrix[index][6] = index % 2 === 0;
      reserved[index][6] = true;
    }
  }
  const formatPositionsA = [
    [0, 8], [1, 8], [2, 8], [3, 8], [4, 8], [5, 8], [7, 8], [8, 8],
    [8, 7], [8, 5], [8, 4], [8, 3], [8, 2], [8, 1], [8, 0],
  ];
  const formatPositionsB = [
    [8, SIZE - 1], [8, SIZE - 2], [8, SIZE - 3], [8, SIZE - 4], [8, SIZE - 5], [8, SIZE - 6], [8, SIZE - 7], [8, SIZE - 8],
    [SIZE - 7, 8], [SIZE - 6, 8], [SIZE - 5, 8], [SIZE - 4, 8], [SIZE - 3, 8], [SIZE - 2, 8], [SIZE - 1, 8],
  ];
  [...formatPositionsA, ...formatPositionsB].forEach(([row, column]) => { reserved[row][column] = true; });
  matrix[SIZE - 8][8] = true;
  reserved[SIZE - 8][8] = true;

  const bytes = encodeData(text);
  const dataBits: number[] = [];
  bytes.forEach((value) => appendBits(dataBits, value, 8));
  let bitIndex = 0;
  let upward = true;
  for (let column = SIZE - 1; column > 0; column -= 2) {
    if (column === 6) column -= 1;
    for (let offset = 0; offset < SIZE; offset += 1) {
      const row = upward ? SIZE - 1 - offset : offset;
      for (let side = 0; side < 2; side += 1) {
        const targetColumn = column - side;
        if (reserved[row][targetColumn]) continue;
        const raw = dataBits[bitIndex++] === 1;
        const masked = raw !== ((row + targetColumn) % 2 === 0);
        matrix[row][targetColumn] = masked;
      }
    }
    upward = !upward;
  }
  const format = bchFormat(0b01000);
  formatPositionsA.forEach(([row, column], index) => { matrix[row][column] = ((format >> index) & 1) === 1; });
  formatPositionsB.forEach(([row, column], index) => { matrix[row][column] = ((format >> index) & 1) === 1; });
  return matrix as boolean[][];
}
