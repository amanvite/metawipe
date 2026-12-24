function buildMinimalOrientationApp1(orientation: number): Uint8Array {
  return new Uint8Array([
    0xff, 0xe1,
    0x00, 0x22,
    0x45, 0x78, 0x69, 0x66, 0x00, 0x00,
    0x4d, 0x4d,
    0x00, 0x2a,
    0x00, 0x00, 0x00, 0x08,
    0x00, 0x01,
    0x01, 0x12,
    0x00, 0x03,
    0x00, 0x00, 0x00, 0x01,
    0x00, orientation & 0xff, 0x00, 0x00,
    0x00, 0x00, 0x00, 0x00,
  ]);
}

export function scrubJpeg(bytes: Uint8Array, orientation = 1): Uint8Array<ArrayBuffer> {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
    throw new Error('Invalid JPEG file');
  }

  const chunks: Uint8Array[] = [bytes.subarray(0, 2)];

  if (orientation >= 2 && orientation <= 8) {
    chunks.push(buildMinimalOrientationApp1(orientation));
  }

  let offset = 2;

  while (offset < bytes.length) {
    if (bytes[offset] !== 0xff) {
      chunks.push(bytes.subarray(offset));
      break;
    }

    while (offset < bytes.length && bytes[offset] === 0xff) {
      offset++;
    }
    if (offset >= bytes.length) break;

    const marker = bytes[offset];
    offset++;

    if (marker === 0xd9) {
      chunks.push(new Uint8Array([0xff, 0xd9]));
      break;
    }

    if (marker === 0xda) {
      chunks.push(bytes.subarray(offset - 2));
      break;
    }

    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      chunks.push(new Uint8Array([0xff, marker]));
      continue;
    }

    if (offset + 2 > bytes.length) break;
    const segmentLength = (bytes[offset] << 8) | bytes[offset + 1];
    const segmentEnd = offset + segmentLength;

    if (segmentLength < 2 || segmentEnd > bytes.length) {
      chunks.push(bytes.subarray(offset - 2));
      break;
    }

    const isApp0 = marker === 0xe0;
    const isIccProfile = marker === 0xe2;
    const isOtherApp = marker >= 0xe1 && marker <= 0xef;
    const isComment = marker === 0xfe;

    if (isApp0 || isIccProfile || (!isOtherApp && !isComment)) {
      chunks.push(bytes.subarray(offset - 2, segmentEnd));
    }

    offset = segmentEnd;
  }

  const totalLength = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const output = new Uint8Array(totalLength);
  let cursor = 0;

  for (const chunk of chunks) {
    output.set(chunk, cursor);
    cursor += chunk.length;
  }

  return output;
}