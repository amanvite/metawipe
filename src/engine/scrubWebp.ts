export function scrubWebp(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  if (bytes.length < 12) {
    throw new Error('Invalid WebP file');
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const decoder = new TextDecoder('latin1');
  const keptChunks: Uint8Array[] = [];

  let offset = 12;

  while (offset + 8 <= bytes.length) {
    const fourCC = decoder.decode(bytes.subarray(offset, offset + 4));
    const chunkSize = view.getUint32(offset + 4, true);
    const paddedSize = chunkSize + (chunkSize % 2);
    const chunkEnd = offset + 8 + paddedSize;

    if (chunkEnd > bytes.length) {
      break;
    }

    if (fourCC !== 'EXIF' && fourCC !== 'XMP ') {
      const chunkCopy = new Uint8Array(bytes.subarray(offset, chunkEnd));
      if (fourCC === 'VP8X' && chunkCopy.length >= 9) {
        chunkCopy[8] &= ~0x0c;
      }
      keptChunks.push(chunkCopy);
    }

    offset = chunkEnd;
  }

  const payloadLength = keptChunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const output = new Uint8Array(12 + payloadLength);
  const outView = new DataView(output.buffer);

  output.set(bytes.subarray(0, 12), 0);
  outView.setUint32(4, 4 + payloadLength, true);

  let cursor = 12;
  for (const chunk of keptChunks) {
    output.set(chunk, cursor);
    cursor += chunk.length;
  }

  return output;
}