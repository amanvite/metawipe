import exifr from 'exifr';
import { PDFDocument, PDFName, PDFRawStream, decodePDFRawStream } from 'pdf-lib';
import type {
  BinarySegment,
  FileSummary,
  InspectionResult,
  MetadataCategory,
  MetadataEntry,
  RiskLevel,
  SupportedFormat,
} from '../types';

export interface InspectFileMeta {
  mimeType?: string;
  lastModified?: number;
}

const HIGH_RISK_KEYS = new Set([
  'latitude',
  'longitude',
  'GPSLatitude',
  'GPSLongitude',
  'GPSAltitude',
  'GPSPosition',
  'GPSImgDirection',
  'Artist',
  'Author',
  'Creator',
  'Copyright',
  'OwnerName',
  'CameraOwnerName',
  'BodySerialNumber',
  'LensSerialNumber',
  'SerialNumber',
  'ImageUniqueID',
  'HostComputer',
  'DocumentID',
  'InstanceID',
]);

const MEDIUM_RISK_KEYS = new Set([
  'Make',
  'Model',
  'LensMake',
  'LensModel',
  'Software',
  'Producer',
  'ProcessingSoftware',
  'CreatorTool',
  'Application',
  'UserComment',
  'ImageDescription',
  'Description',
  'Subject',
  'Keywords',
  'Title',
  'Comment',
]);

const CAMERA_KEYS = new Set([
  'ExposureTime',
  'FNumber',
  'ISO',
  'ISOSpeedRatings',
  'FocalLength',
  'FocalLengthIn35mmFormat',
  'ApertureValue',
  'ShutterSpeedValue',
  'ExposureProgram',
  'ExposureBiasValue',
  'MeteringMode',
  'Flash',
  'WhiteBalance',
  'DigitalZoomRatio',
  'SceneCaptureType',
]);

const MIME_BY_FORMAT: Record<SupportedFormat, string> = {
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  pdf: 'application/pdf',
  unsupported: 'application/octet-stream',
};

const STRIPPED_PNG_CHUNKS = new Set(['eXIf', 'tEXt', 'zTXt', 'iTXt', 'tIME']);

export function detectFormat(bytes: Uint8Array): SupportedFormat {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'jpeg';
  }
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'png';
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'webp';
  }
  if (
    bytes.length >= 5 &&
    bytes[0] === 0x25 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x44 &&
    bytes[3] === 0x46 &&
    bytes[4] === 0x2d
  ) {
    return 'pdf';
  }
  return 'unsupported';
}

function getMagicHex(bytes: Uint8Array): string {
  return Array.from(bytes.subarray(0, 8))
    .map((b) => b.toString(16).padStart(2, '0').toUpperCase())
    .join(' ');
}

async function computeSha256(bytes: Uint8Array): Promise<string> {
  if (typeof crypto === 'undefined' || !crypto.subtle) return 'Unavailable';
  try {
    const hashBuffer = await crypto.subtle.digest('SHA-256', bytes.slice());
    return Array.from(new Uint8Array(hashBuffer))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  } catch {
    return 'Unavailable';
  }
}

function gcd(a: number, b: number): number {
  let x = Math.abs(a);
  let y = Math.abs(b);
  while (y !== 0) {
    const temp = y;
    y = x % y;
    x = temp;
  }
  return x || 1;
}

function applyDimensions(summary: FileSummary, width: number, height: number): void {
  if (width <= 0 || height <= 0) return;
  summary.width = width;
  summary.height = height;
  const mp = (width * height) / 1_000_000;
  summary.megapixels = mp >= 0.1 ? `${mp.toFixed(2)} MP` : `${(width * height).toLocaleString()} px`;
  const divisor = gcd(width, height);
  const rw = width / divisor;
  const rh = height / divisor;
  summary.aspectRatio = rw <= 32 && rh <= 32 ? `${rw}:${rh}` : `${(width / height).toFixed(2)}:1`;
}

function classifyTag(key: string): { risk: RiskLevel; category: MetadataCategory } {
  const lower = key.toLowerCase();

  if (lower.includes('gps') || lower === 'latitude' || lower === 'longitude') {
    return { risk: 'high', category: 'location' };
  }
  if (
    HIGH_RISK_KEYS.has(key) ||
    lower.includes('author') ||
    lower.includes('owner') ||
    lower.includes('serial') ||
    lower.includes('artist') ||
    lower.includes('copyright')
  ) {
    return { risk: 'high', category: 'identity' };
  }
  if (lower.includes('make') || lower.includes('model') || lower.includes('lens')) {
    return { risk: 'medium', category: 'device' };
  }
  if (
    MEDIUM_RISK_KEYS.has(key) ||
    lower.includes('software') ||
    lower.includes('producer') ||
    lower.includes('creator') ||
    lower.includes('comment')
  ) {
    return { risk: 'medium', category: 'software' };
  }
  if (CAMERA_KEYS.has(key)) {
    return { risk: 'low', category: 'camera' };
  }
  if (lower.includes('date') || lower.includes('time')) {
    return { risk: 'low', category: 'time' };
  }
  return { risk: 'low', category: 'other' };
}

function formatLabel(key: string): string {
  return key
    .replace(/^GPS/, 'GPS ')
    .replace(/^png:/, '')
    .replace(/^xmp:/, '')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .trim();
}

function formatValue(key: string, value: unknown): string | null {
  if (value === null || value === undefined) return null;

  if (key === 'ExposureTime' && typeof value === 'number' && value > 0) {
    return value < 1 ? `1/${Math.round(1 / value)} s` : `${value} s`;
  }
  if (key === 'FNumber' && typeof value === 'number' && value > 0) {
    return `f/${Math.round(value * 10) / 10}`;
  }
  if (key === 'FocalLength' && typeof value === 'number' && value > 0) {
    return `${Math.round(value * 10) / 10} mm`;
  }

  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'string') {
    const trimmed = value.replace(/\0/g, '').trim();
    return trimmed.length > 0 ? trimmed.slice(0, 260) : null;
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? String(Math.round(value * 100000) / 100000) : null;
  }
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (Array.isArray(value)) {
    const joined = value
      .slice(0, 8)
      .map((item) => (typeof item === 'number' || typeof item === 'string' ? String(item) : ''))
      .filter(Boolean)
      .join(', ');
    return joined.length > 0 ? joined : null;
  }
  return null;
}

function describeJpegMarker(marker: number, payload: Uint8Array, decoder: TextDecoder): {
  name: string;
  description: string;
  action: 'keep' | 'strip';
} {
  const head = decoder.decode(payload.subarray(0, Math.min(32, payload.length)));

  if (marker === 0xe0) {
    return {
      name: 'APP0',
      description: head.startsWith('JFIF') ? 'JFIF container header' : 'Application segment 0',
      action: 'keep',
    };
  }
  if (marker === 0xe1) {
    if (head.startsWith('Exif')) {
      return { name: 'APP1 (EXIF)', description: 'Camera, GPS & TIFF metadata', action: 'strip' };
    }
    if (head.includes('adobe.com/xap')) {
      return { name: 'APP1 (XMP)', description: 'Adobe XMP XML packet', action: 'strip' };
    }
    return { name: 'APP1', description: 'Extended metadata block', action: 'strip' };
  }
  if (marker === 0xe2) {
    return {
      name: 'APP2',
      description: head.startsWith('ICC_PROFILE') ? 'ICC color profile' : 'Application segment 2',
      action: 'keep',
    };
  }
  if (marker === 0xed) {
    return { name: 'APP13 (IPTC)', description: 'Photoshop / IPTC caption metadata', action: 'strip' };
  }
  if (marker === 0xee) {
    return { name: 'APP14', description: 'Adobe color transform header', action: 'strip' };
  }
  if (marker >= 0xe3 && marker <= 0xef) {
    return {
      name: `APP${marker - 0xe0}`,
      description: 'Vendor application metadata',
      action: 'strip',
    };
  }
  if (marker === 0xfe) {
    return { name: 'COM', description: 'Embedded text comment', action: 'strip' };
  }
  if (marker === 0xdb) {
    return { name: 'DQT', description: 'Quantization table', action: 'keep' };
  }
  if (marker === 0xc4) {
    return { name: 'DHT', description: 'Huffman coding table', action: 'keep' };
  }
  if (marker === 0xc0) {
    return { name: 'SOF0', description: 'Baseline DCT frame header', action: 'keep' };
  }
  if (marker === 0xc2) {
    return { name: 'SOF2', description: 'Progressive DCT frame header', action: 'keep' };
  }
  if (marker === 0xdd) {
    return { name: 'DRI', description: 'Restart interval', action: 'keep' };
  }
  return {
    name: `0xFF${marker.toString(16).toUpperCase().padStart(2, '0')}`,
    description: 'JPEG bitstream marker',
    action: 'keep',
  };
}

function analyzeJpegBinary(
  bytes: Uint8Array,
  summary: FileSummary,
): { segments: BinarySegment[]; extraEntries: MetadataEntry[] } {
  const segments: BinarySegment[] = [];
  const extraEntries: MetadataEntry[] = [];
  const decoder = new TextDecoder('latin1');
  const utf8Decoder = new TextDecoder('utf-8', { fatal: false });

  segments.push({
    name: 'SOI',
    description: 'Start of JPEG image',
    offset: 0,
    size: 2,
    action: 'keep',
  });

  let offset = 2;

  while (offset < bytes.length) {
    if (bytes[offset] !== 0xff) break;
    const markerStart = offset;
    while (offset < bytes.length && bytes[offset] === 0xff) offset++;
    if (offset >= bytes.length) break;

    const marker = bytes[offset];
    offset++;

    if (marker === 0xd9) {
      segments.push({
        name: 'EOI',
        description: 'End of JPEG image',
        offset: markerStart,
        size: 2,
        action: 'keep',
      });
      break;
    }

    if (marker === 0xda) {
      segments.push({
        name: 'SOS + Scan',
        description: 'Compressed image pixel stream',
        offset: markerStart,
        size: bytes.length - markerStart,
        action: 'keep',
      });
      break;
    }

    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      continue;
    }

    if (offset + 2 > bytes.length) break;
    const segmentLength = (bytes[offset] << 8) | bytes[offset + 1];
    const dataStart = offset + 2;
    const segmentEnd = offset + segmentLength;
    if (segmentLength < 2 || segmentEnd > bytes.length) break;

    const payload = bytes.subarray(dataStart, segmentEnd);
    const meta = describeJpegMarker(marker, payload, decoder);

    segments.push({
      name: meta.name,
      description: meta.description,
      offset: markerStart,
      size: segmentEnd - markerStart,
      action: meta.action,
    });

    if (marker === 0xe0 && payload.length >= 12 && decoder.decode(payload.subarray(0, 5)) === 'JFIF\0') {
      const units = payload[7];
      const xDensity = (payload[8] << 8) | payload[9];
      const yDensity = (payload[10] << 8) | payload[11];
      if (units === 1 && xDensity > 0 && yDensity > 0) {
        summary.dpi = xDensity === yDensity ? `${xDensity} DPI` : `${xDensity} × ${yDensity} DPI`;
      } else if (units === 2 && xDensity > 0) {
        summary.dpi = `${Math.round(xDensity * 2.54)} DPI`;
      }
    }

    if (marker === 0xe2 && decoder.decode(payload.subarray(0, 12)) === 'ICC_PROFILE\0') {
      summary.iccProfile = summary.iccProfile ?? 'Embedded ICC Profile';
    }

    if (marker === 0xfe && payload.length > 0) {
      const comment = utf8Decoder.decode(payload).replace(/\0/g, '').trim();
      if (comment) {
        extraEntries.push({
          key: 'JPEGComment',
          label: 'JPEG Comment',
          value: comment.slice(0, 260),
          risk: 'medium',
          category: 'software',
        });
      }
    }

    if ((marker === 0xc0 || marker === 0xc1 || marker === 0xc2 || marker === 0xc3) && payload.length >= 6) {
      const precision = payload[0];
      const height = (payload[1] << 8) | payload[2];
      const width = (payload[3] << 8) | payload[4];
      const components = payload[5];

      applyDimensions(summary, width, height);
      summary.bitDepth = `${precision}-bit per channel`;
      summary.encoding =
        marker === 0xc2
          ? 'Progressive DCT (SOF2)'
          : marker === 0xc0
            ? 'Baseline DCT (SOF0)'
            : marker === 0xc1
              ? 'Extended Sequential DCT'
              : 'Lossless JPEG';

      summary.colorInfo =
        components === 1
          ? 'Grayscale (1 channel)'
          : components === 3
            ? 'YCbCr (3 channels)'
            : components === 4
              ? 'CMYK / YCCK (4 channels)'
              : `${components} channels`;

      if (components === 3 && payload.length >= 15) {
        const ySample = payload[7];
        const h1 = ySample >> 4;
        const v1 = ySample & 0x0f;
        const cbSample = payload[10];
        const crSample = payload[13];
        if (cbSample === 0x11 && crSample === 0x11) {
          if (h1 === 2 && v1 === 2) summary.subsampling = '4:2:0';
          else if (h1 === 2 && v1 === 1) summary.subsampling = '4:2:2';
          else if (h1 === 1 && v1 === 1) summary.subsampling = '4:4:4';
          else if (h1 === 1 && v1 === 2) summary.subsampling = '4:4:0';
        }
      }
    }

    offset = segmentEnd;
  }

  return { segments, extraEntries };
}

function analyzePngBinary(
  bytes: Uint8Array,
  summary: FileSummary,
): { segments: BinarySegment[]; extraEntries: MetadataEntry[] } {
  const segments: BinarySegment[] = [];
  const extraEntries: MetadataEntry[] = [];
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const decoder = new TextDecoder('latin1');

  const pngColorTypes: Record<number, string> = {
    0: 'Grayscale',
    2: 'RGB (Truecolor)',
    3: 'Indexed Palette',
    4: 'Grayscale + Alpha',
    6: 'RGBA (Truecolor + Alpha)',
  };

  const pngChunkDescriptions: Record<string, string> = {
    IHDR: 'Image dimensions & color format',
    PLTE: 'Indexed color palette',
    IDAT: 'Compressed pixel data',
    IEND: 'End of PNG stream',
    tRNS: 'Transparency table',
    gAMA: 'Gamma calibration value',
    cHRM: 'Chromaticity coordinates',
    sRGB: 'Standard RGB color intent',
    iCCP: 'Embedded ICC color profile',
    pHYs: 'Physical pixel density',
    eXIf: 'Embedded EXIF metadata',
    tEXt: 'Uncompressed text metadata',
    zTXt: 'Compressed text metadata',
    iTXt: 'International UTF-8 text metadata',
    tIME: 'Last modification timestamp',
  };

  let offset = 8;
  let idatBytes = 0;
  let idatCount = 0;
  let firstIdatOffset = -1;

  while (offset + 12 <= bytes.length) {
    const length = view.getUint32(offset, false);
    const type = decoder.decode(bytes.subarray(offset + 4, offset + 8));
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    const chunkEnd = dataEnd + 4;
    if (chunkEnd > bytes.length) break;

    const totalSize = chunkEnd - offset;

    if (type === 'IDAT') {
      if (firstIdatOffset === -1) firstIdatOffset = offset;
      idatBytes += totalSize;
      idatCount += 1;
    } else {
      if (idatCount > 0) {
        segments.push({
          name: idatCount > 1 ? `IDAT (×${idatCount})` : 'IDAT',
          description: 'Compressed image pixel data',
          offset: firstIdatOffset,
          size: idatBytes,
          action: 'keep',
        });
        idatBytes = 0;
        idatCount = 0;
        firstIdatOffset = -1;
      }

      segments.push({
        name: type,
        description: pngChunkDescriptions[type] ?? 'PNG ancillary chunk',
        offset,
        size: totalSize,
        action: STRIPPED_PNG_CHUNKS.has(type) ? 'strip' : 'keep',
      });
    }

    if (type === 'IHDR' && length >= 13) {
      const width = view.getUint32(dataStart, false);
      const height = view.getUint32(dataStart + 4, false);
      const bitDepth = bytes[dataStart + 8];
      const colorType = bytes[dataStart + 9];
      const interlace = bytes[dataStart + 12];

      applyDimensions(summary, width, height);
      summary.bitDepth = `${bitDepth}-bit`;
      summary.colorInfo = pngColorTypes[colorType] ?? `Color type ${colorType}`;
      summary.encoding = interlace === 1 ? 'PNG (Adam7 Interlaced)' : 'PNG (Non-interlaced)';
    } else if (type === 'pHYs' && length === 9) {
      const ppuX = view.getUint32(dataStart, false);
      const unit = bytes[dataStart + 8];
      if (unit === 1 && ppuX > 0) {
        summary.dpi = `${Math.round(ppuX * 0.0254)} DPI`;
      }
    } else if (type === 'iCCP' && length > 2) {
      const chunkBytes = bytes.subarray(dataStart, dataEnd);
      const sep = chunkBytes.indexOf(0);
      if (sep > 0) {
        summary.iccProfile = decoder.decode(chunkBytes.subarray(0, sep)).trim();
      }
    } else if (type === 'sRGB') {
      summary.iccProfile = summary.iccProfile ?? 'sRGB';
    } else if (type === 'tEXt' || type === 'iTXt') {
      const chunkBytes = bytes.subarray(dataStart, dataEnd);
      const sepIndex = chunkBytes.indexOf(0);
      if (sepIndex > 0) {
        const key = decoder.decode(chunkBytes.subarray(0, sepIndex)).trim();
        const rawVal = decoder.decode(chunkBytes.subarray(sepIndex + 1)).replace(/\0/g, ' ').trim();
        if (key && rawVal) {
          const { risk, category } = classifyTag(key);
          extraEntries.push({
            key: `png:${key}`,
            label: formatLabel(key),
            value: rawVal.slice(0, 260),
            risk,
            category,
          });
        }
      }
    } else if (type === 'zTXt') {
      const chunkBytes = bytes.subarray(dataStart, dataEnd);
      const sepIndex = chunkBytes.indexOf(0);
      if (sepIndex > 0) {
        const key = decoder.decode(chunkBytes.subarray(0, sepIndex)).trim();
        const { risk, category } = classifyTag(key);
        extraEntries.push({
          key: `png:${key}`,
          label: formatLabel(key),
          value: 'Compressed PNG text chunk',
          risk,
          category,
        });
      }
    } else if (type === 'tIME' && length === 7) {
      const year = view.getUint16(dataStart, false);
      const month = String(bytes[dataStart + 2]).padStart(2, '0');
      const day = String(bytes[dataStart + 3]).padStart(2, '0');
      const hour = String(bytes[dataStart + 4]).padStart(2, '0');
      const min = String(bytes[dataStart + 5]).padStart(2, '0');
      const sec = String(bytes[dataStart + 6]).padStart(2, '0');
      extraEntries.push({
        key: 'png:tIME',
        label: 'Last Modified Time',
        value: `${year}-${month}-${day} ${hour}:${min}:${sec} UTC`,
        risk: 'low',
        category: 'time',
      });
    }

    offset = chunkEnd;
    if (type === 'IEND') break;
  }

  return { segments, extraEntries };
}

function analyzeWebpBinary(bytes: Uint8Array, summary: FileSummary): BinarySegment[] {
  const segments: BinarySegment[] = [];
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const decoder = new TextDecoder('latin1');

  const descriptions: Record<string, string> = {
    VP8X: 'Extended WebP feature header',
    'VP8 ': 'Lossy VP8 bitstream',
    VP8L: 'Lossless VP8L bitstream',
    ALPH: 'Alpha transparency channel',
    ICCP: 'ICC color profile',
    EXIF: 'Embedded EXIF metadata',
    'XMP ': 'Embedded XMP XML metadata',
    ANIM: 'Animation parameters',
    ANMF: 'Animation frame',
  };

  let offset = 12;

  while (offset + 8 <= bytes.length) {
    const fourCC = decoder.decode(bytes.subarray(offset, offset + 4));
    const chunkSize = view.getUint32(offset + 4, true);
    const paddedSize = chunkSize + (chunkSize % 2);
    const dataStart = offset + 8;
    const chunkEnd = dataStart + paddedSize;
    if (chunkEnd > bytes.length) break;

    segments.push({
      name: fourCC.trim(),
      description: descriptions[fourCC] ?? 'RIFF chunk',
      offset,
      size: chunkEnd - offset,
      action: fourCC === 'EXIF' || fourCC === 'XMP ' ? 'strip' : 'keep',
    });

    if (fourCC === 'VP8X' && chunkSize >= 10) {
      const flags = bytes[dataStart];
      const width =
        1 + (bytes[dataStart + 4] | (bytes[dataStart + 5] << 8) | (bytes[dataStart + 6] << 16));
      const height =
        1 + (bytes[dataStart + 7] | (bytes[dataStart + 8] << 8) | (bytes[dataStart + 9] << 16));
      applyDimensions(summary, width, height);
      summary.colorInfo = flags & 0x10 ? 'RGB + Alpha' : 'RGB';
      if (flags & 0x20) summary.iccProfile = 'Embedded ICC Profile';
    } else if (fourCC === 'VP8 ' && chunkSize >= 10) {
      summary.encoding = 'WebP Lossy (VP8)';
      if (
        bytes[dataStart + 3] === 0x9d &&
        bytes[dataStart + 4] === 0x01 &&
        bytes[dataStart + 5] === 0x2a
      ) {
        const width = view.getUint16(dataStart + 6, true) & 0x3fff;
        const height = view.getUint16(dataStart + 8, true) & 0x3fff;
        applyDimensions(summary, width, height);
      }
    } else if (fourCC === 'VP8L' && chunkSize >= 5 && bytes[dataStart] === 0x2f) {
      summary.encoding = 'WebP Lossless (VP8L)';
      const bits = view.getUint32(dataStart + 1, true);
      const width = (bits & 0x3fff) + 1;
      const height = ((bits >> 14) & 0x3fff) + 1;
      applyDimensions(summary, width, height);
      summary.colorInfo = bits & (1 << 28) ? 'RGBA (Lossless)' : 'RGB (Lossless)';
    }

    offset = chunkEnd;
  }

  return segments;
}

function parseXmpXmlTags(xml: string): MetadataEntry[] {
  const entries: MetadataEntry[] = [];
  const patterns: Array<[string, RegExp]> = [
    ['xmp:CreatorTool', /<xmp:CreatorTool[^>]*>([^<]+)<\/xmp:CreatorTool>/i],
    ['pdf:Producer', /<pdf:Producer[^>]*>([^<]+)<\/pdf:Producer>/i],
    ['xmp:CreateDate', /<xmp:CreateDate[^>]*>([^<]+)<\/xmp:CreateDate>/i],
    ['xmp:ModifyDate', /<xmp:ModifyDate[^>]*>([^<]+)<\/xmp:ModifyDate>/i],
    ['xmpMM:DocumentID', /<xmpMM:DocumentID[^>]*>([^<]+)<\/xmpMM:DocumentID>/i],
    ['xmpMM:InstanceID', /<xmpMM:InstanceID[^>]*>([^<]+)<\/xmpMM:InstanceID>/i],
  ];

  for (const [key, regex] of patterns) {
    const match = xml.match(regex);
    if (!match || !match[1]) continue;
    const value = match[1].trim();
    if (!value) continue;
    const { risk, category } = classifyTag(key.split(':')[1] ?? key);
    entries.push({
      key,
      label: formatLabel(key),
      value: value.slice(0, 260),
      risk,
      category,
    });
  }

  return entries;
}

function describePdfPaper(widthPt: number, heightPt: number): string {
  const w = Math.round(widthPt);
  const h = Math.round(heightPt);
  const min = Math.min(w, h);
  const max = Math.max(w, h);
  let paper = '';
  if (Math.abs(min - 595) <= 4 && Math.abs(max - 842) <= 4) paper = ' (A4)';
  else if (Math.abs(min - 612) <= 4 && Math.abs(max - 792) <= 4) paper = ' (US Letter)';
  else if (Math.abs(min - 612) <= 4 && Math.abs(max - 1008) <= 4) paper = ' (US Legal)';
  return `${w} × ${h} pt${paper}`;
}

async function analyzePdf(
  bytes: Uint8Array,
  summary: FileSummary,
): Promise<{ entries: MetadataEntry[]; segments: BinarySegment[] }> {
  const entries: MetadataEntry[] = [];
  const segments: BinarySegment[] = [];
  const headerText = new TextDecoder('latin1').decode(bytes.subarray(0, 16));
  const versionMatch = headerText.match(/%PDF-(\d+\.\d+)/);
  summary.pdfVersion = versionMatch ? `PDF ${versionMatch[1]}` : 'PDF';

  const pdfDoc = await PDFDocument.load(bytes, {
    updateMetadata: false,
    ignoreEncryption: true,
  });

  summary.pageCount = pdfDoc.getPageCount();
  summary.encrypted = pdfDoc.isEncrypted;

  if (summary.pageCount > 0) {
    const firstPage = pdfDoc.getPage(0);
    const { width, height } = firstPage.getSize();
    summary.pageSize = describePdfPaper(width, height);
  }

  try {
    summary.formFields = pdfDoc.getForm().getFields().length;
  } catch {
    summary.formFields = 0;
  }

  segments.push({
    name: 'Document Pages',
    description: `${summary.pageCount} ${summary.pageCount === 1 ? 'page' : 'pages'}, fonts & vector content`,
    offset: 0,
    size: bytes.byteLength,
    action: 'keep',
  });

  const fields: Array<[string, string | Date | undefined]> = [
    ['Title', pdfDoc.getTitle()],
    ['Author', pdfDoc.getAuthor()],
    ['Subject', pdfDoc.getSubject()],
    ['Keywords', pdfDoc.getKeywords()],
    ['Creator', pdfDoc.getCreator()],
    ['Producer', pdfDoc.getProducer()],
    ['CreationDate', pdfDoc.getCreationDate()],
    ['ModificationDate', pdfDoc.getModificationDate()],
  ];

  let infoFieldCount = 0;
  for (const [key, rawValue] of fields) {
    const value = formatValue(key, rawValue);
    if (!value) continue;
    infoFieldCount++;
    const { risk, category } = classifyTag(key);
    entries.push({
      key,
      label: formatLabel(key),
      value,
      risk,
      category,
    });
  }

  if (infoFieldCount > 0) {
    segments.push({
      name: '/Info Dictionary',
      description: `${infoFieldCount} document info ${infoFieldCount === 1 ? 'field' : 'fields'}`,
      offset: 0,
      size: 0,
      action: 'strip',
    });
  }

  if (pdfDoc.catalog.has(PDFName.of('Metadata'))) {
    let xmpSize = 0;
    let parsedAnyXmp = false;
    try {
      const metaObj = pdfDoc.catalog.lookup(PDFName.of('Metadata'));
      if (metaObj instanceof PDFRawStream) {
        xmpSize = metaObj.contents.byteLength;
        const decoded = decodePDFRawStream(metaObj).decode();
        const xmlText = new TextDecoder('utf-8', { fatal: false }).decode(decoded);
        const xmlTags = parseXmpXmlTags(xmlText);
        if (xmlTags.length > 0) {
          parsedAnyXmp = true;
          entries.push(...xmlTags);
        }
      }
    } catch {
      // Fallback entry added below
    }

    if (!parsedAnyXmp) {
      entries.push({
        key: 'XMPMetadata',
        label: 'Embedded XMP Stream',
        value: xmpSize > 0 ? `XML stream (${xmpSize.toLocaleString()} bytes)` : 'Present in PDF catalog',
        risk: 'medium',
        category: 'software',
      });
    }

    segments.push({
      name: '/Metadata (XMP)',
      description: 'Catalog XML metadata packet',
      offset: 0,
      size: xmpSize,
      action: 'strip',
    });
  }

  return { entries, segments };
}

function summarizeResult(
  format: SupportedFormat,
  entries: MetadataEntry[],
  orientation: number,
  summary: FileSummary,
  segments: BinarySegment[],
): InspectionResult {
  const riskOrder: Record<RiskLevel, number> = { high: 0, medium: 1, low: 2 };
  entries.sort((a, b) => riskOrder[a.risk] - riskOrder[b.risk]);

  return {
    format,
    entries,
    orientation,
    highRiskCount: entries.filter((e) => e.risk === 'high').length,
    mediumRiskCount: entries.filter((e) => e.risk === 'medium').length,
    lowRiskCount: entries.filter((e) => e.risk === 'low').length,
    summary,
    segments,
  };
}

export async function inspectFile(
  bytes: Uint8Array,
  meta?: InspectFileMeta,
): Promise<InspectionResult> {
  const format = detectFormat(bytes);
  const sha256 = await computeSha256(bytes);

  const summary: FileSummary = {
    format,
    mimeType: meta?.mimeType || MIME_BY_FORMAT[format],
    sizeBytes: bytes.byteLength,
    magicHex: getMagicHex(bytes),
    sha256,
    lastModified: meta?.lastModified,
  };

  if (format === 'unsupported') {
    return summarizeResult(format, [], 1, summary, []);
  }

  if (format === 'pdf') {
    const { entries, segments } = await analyzePdf(bytes, summary);
    return summarizeResult(format, entries, 1, summary, segments);
  }

  const entries: MetadataEntry[] = [];
  const seenKeys = new Set<string>();
  let orientation = 1;
  let segments: BinarySegment[] = [];

  if (format === 'jpeg') {
    const analyzed = analyzeJpegBinary(bytes, summary);
    segments = analyzed.segments;
    for (const entry of analyzed.extraEntries) {
      seenKeys.add(entry.key.toLowerCase());
      entries.push(entry);
    }
  } else if (format === 'png') {
    const analyzed = analyzePngBinary(bytes, summary);
    segments = analyzed.segments;
    for (const entry of analyzed.extraEntries) {
      seenKeys.add(entry.label.toLowerCase());
      entries.push(entry);
    }
  } else if (format === 'webp') {
    segments = analyzeWebpBinary(bytes, summary);
  }

  try {
    const parsed = await exifr.parse(bytes, {
      tiff: true,
      xmp: true,
      iptc: true,
      gps: true,
      jfif: false,
      ihdr: false,
      icc: true,
      translateValues: true,
    });

    if (parsed && typeof parsed === 'object') {
      if (typeof parsed.Orientation === 'number' && parsed.Orientation >= 1 && parsed.Orientation <= 8) {
        orientation = parsed.Orientation;
      }

      if (typeof parsed.ProfileDescription === 'string' && parsed.ProfileDescription.trim()) {
        summary.iccProfile = parsed.ProfileDescription.trim();
      }

      const skipStructural = new Set([
        'ImageWidth',
        'ImageHeight',
        'ExifImageWidth',
        'ExifImageHeight',
        'Orientation',
        'ProfileDescription',
        'ProfileCMMType',
        'ProfileVersion',
        'ProfileClass',
        'ColorSpaceData',
        'ProfileConnectionSpace',
        'PrimaryPlatform',
        'ProfileCreator',
      ]);

      for (const [key, rawValue] of Object.entries(parsed)) {
        if (skipStructural.has(key)) continue;
        const formatted = formatValue(key, rawValue);
        if (!formatted) continue;
        if (seenKeys.has(key.toLowerCase())) continue;
        seenKeys.add(key.toLowerCase());
        const { risk, category } = classifyTag(key);
        entries.push({
          key,
          label: formatLabel(key),
          value: formatted,
          risk,
          category,
        });
      }
    }
  } catch {
    // Binary structure and raw chunks above still populate even if EXIF is absent/malformed
  }

  return summarizeResult(format, entries, orientation, summary, segments);
}