export function schedulingUtf8ByteLength(value: string): number {
  let byteLength = 0;
  for (let index = 0; index < value.length; index += 1) {
    const code = value.codePointAt(index) || 0;
    if (code > 0xFFFF) index += 1;
    byteLength += code <= 0x7F ? 1 : code <= 0x7FF ? 2 : code <= 0xFFFF ? 3 : 4;
  }
  return byteLength;
}

export function chunkSchedulingJsonPayload(value: unknown, maximumCharacters = 180_000): { chunks: string[]; byteLength: number } {
  const json = JSON.stringify(value);
  const chunks: string[] = [];
  let start = 0;
  while (start < json.length) {
    let end = Math.min(json.length, start + maximumCharacters);
    const finalCode = json.charCodeAt(end - 1);
    if (finalCode >= 0xD800 && finalCode <= 0xDBFF) end -= 1;
    chunks.push(json.slice(start, end));
    start = end;
  }
  return { chunks, byteLength: schedulingUtf8ByteLength(json) };
}

export function joinSchedulingJsonChunks(chunks: string[]): unknown {
  return JSON.parse(chunks.join(''));
}
