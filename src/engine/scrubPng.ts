const STRIPPED_PNG_CHUNKS = new Set(['eXIf', 'tEXt', 'zTXt', 'iTXt', 'tIME']);

export function scrubPng(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  if (bytes.length < 8) {
    throw new Error('Invalid PNG file');
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const decoder = new TextDecoder('latin1');
  const keptChunks: Uint8Array[] = [bytes.subarray(0, 8)];

  let offset = 8;

  while (offset + 12 <= bytes.length) {
    const dataLength = view.getUint32(offset, false);
    const type = decoder.decode(bytes.subarray(offset + 4, offset + 8));
    const chunkEnd = offset + 12 + dataLength;

    if (chunkEnd > bytes.length) {
      throw new Error('Corrupted PNG chunk length');
    }

    if (!STRIPPED_PNG_CHUNKS.has(type)) {
      keptChunks.push(bytes.subarray(offset, chunkEnd));
    }

    offset = chunkEnd;
    if (type === 'IEND') break;
  }

  const totalLength = keptChunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const output = new Uint8Array(totalLength);
  let cursor = 0;

  for (const chunk of keptChunks) {
    output.set(chunk, cursor);
    cursor += chunk.length;
  }

  return output;
}