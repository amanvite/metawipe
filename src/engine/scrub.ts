import { inspectFile } from './inspect';
import { scrubJpeg } from './scrubJpeg';
import { scrubPng } from './scrubPng';
import { scrubWebp } from './scrubWebp';
import { scrubPdf } from './scrubPdf';
import type { ScrubResult, SupportedFormat } from '../types';

const MIME_BY_FORMAT: Record<Exclude<SupportedFormat, 'unsupported'>, string> = {
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  pdf: 'application/pdf',
};

function buildCleanFileName(originalName: string): string {
  const lastDot = originalName.lastIndexOf('.');
  if (lastDot <= 0) return `${originalName}_clean`;
  const base = originalName.slice(0, lastDot);
  const ext = originalName.slice(lastDot);
  return `${base}_clean${ext}`;
}

export async function scrubFile(file: File): Promise<ScrubResult> {
  const buffer = await file.arrayBuffer();
  const inputBytes = new Uint8Array(buffer);
  const before = await inspectFile(inputBytes, {
    mimeType: file.type,
    lastModified: file.lastModified,
  });

  if (before.format === 'unsupported') {
    throw new Error(`Unsupported file format: ${file.name}`);
  }

  let cleanBytes: Uint8Array<ArrayBuffer>;

  switch (before.format) {
    case 'jpeg':
      cleanBytes = scrubJpeg(inputBytes, before.orientation);
      break;
    case 'png':
      cleanBytes = scrubPng(inputBytes);
      break;
    case 'webp':
      cleanBytes = scrubWebp(inputBytes);
      break;
    case 'pdf':
      cleanBytes = await scrubPdf(inputBytes);
      break;
  }

  const mimeType = MIME_BY_FORMAT[before.format];
  const after = await inspectFile(cleanBytes, { mimeType });
  const cleanBlob = new Blob([cleanBytes], { type: mimeType });

  return {
    cleanBlob,
    cleanFileName: buildCleanFileName(file.name),
    originalSize: inputBytes.byteLength,
    cleanSize: cleanBytes.byteLength,
    bytesRemoved: Math.max(0, inputBytes.byteLength - cleanBytes.byteLength),
    method: 'lossless',
    before,
    after,
  };
}