export type RiskLevel = 'high' | 'medium' | 'low';

export type MetadataCategory =
  | 'location'
  | 'identity'
  | 'device'
  | 'camera'
  | 'software'
  | 'time'
  | 'other';

export interface MetadataEntry {
  key: string;
  label: string;
  value: string;
  risk: RiskLevel;
  category: MetadataCategory;
}

export interface BinarySegment {
  name: string;
  description: string;
  offset: number;
  size: number;
  action: 'keep' | 'strip';
}

export interface FileSummary {
  format: SupportedFormat;
  mimeType: string;
  sizeBytes: number;
  magicHex: string;
  sha256: string;
  lastModified?: number;
  width?: number;
  height?: number;
  megapixels?: string;
  aspectRatio?: string;
  bitDepth?: string;
  colorInfo?: string;
  encoding?: string;
  subsampling?: string;
  dpi?: string;
  iccProfile?: string;
  pdfVersion?: string;
  pageCount?: number;
  pageSize?: string;
  encrypted?: boolean;
  formFields?: number;
}

export type SupportedFormat = 'jpeg' | 'png' | 'webp' | 'pdf' | 'unsupported';

export interface InspectionResult {
  format: SupportedFormat;
  entries: MetadataEntry[];
  orientation: number;
  highRiskCount: number;
  mediumRiskCount: number;
  lowRiskCount: number;
  summary: FileSummary;
  segments: BinarySegment[];
}

export interface ScrubResult {
  cleanBlob: Blob;
  cleanFileName: string;
  originalSize: number;
  cleanSize: number;
  bytesRemoved: number;
  method: 'lossless';
  before: InspectionResult;
  after: InspectionResult;
}