import { useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Check,
  Copy,
  Download,
  FileText,
  Loader2,
} from 'lucide-react';
import type { FileSummary, InspectionResult, ScrubResult } from '../types';
import { downloadBlob, formatBytes } from '../utils/format';
import { MetadataTable } from './MetadataTable';

export interface FileQueueItem {
  id: string;
  file: File;
  previewUrl: string | null;
  status: 'inspecting' | 'ready' | 'scrubbing' | 'done' | 'error';
  inspection?: InspectionResult;
  result?: ScrubResult;
  error?: string;
}

interface InspectorProps {
  item: FileQueueItem;
  keepOriginalName: boolean;
  onScrub: (id: string) => void;
}

type SectionTab = 'metadata' | 'details' | 'structure';

function buildSummaryPairs(summary: FileSummary): Array<{ label: string; value: string; mono?: boolean }> {
  const rows: Array<{ label: string; value: string; mono?: boolean }> = [];

  rows.push({ label: 'Format', value: summary.format.toUpperCase() });
  rows.push({ label: 'MIME type', value: summary.mimeType, mono: true });
  rows.push({
    label: 'File size',
    value: `${formatBytes(summary.sizeBytes)} (${summary.sizeBytes.toLocaleString()} bytes)`,
    mono: true,
  });

  if (summary.width && summary.height) {
    rows.push({
      label: 'Dimensions',
      value: `${summary.width.toLocaleString()} × ${summary.height.toLocaleString()} px`,
      mono: true,
    });
  }
  if (summary.megapixels) {
    rows.push({ label: 'Resolution', value: summary.megapixels });
  }
  if (summary.aspectRatio) {
    rows.push({ label: 'Aspect ratio', value: summary.aspectRatio, mono: true });
  }
  if (summary.encoding) {
    rows.push({ label: 'Encoding', value: summary.encoding });
  }
  if (summary.colorInfo) {
    rows.push({ label: 'Color model', value: summary.colorInfo });
  }
  if (summary.bitDepth) {
    rows.push({ label: 'Bit depth', value: summary.bitDepth });
  }
  if (summary.subsampling) {
    rows.push({ label: 'Chroma subsampling', value: summary.subsampling, mono: true });
  }
  if (summary.dpi) {
    rows.push({ label: 'Pixel density', value: summary.dpi, mono: true });
  }
  if (summary.iccProfile) {
    rows.push({ label: 'Color profile', value: summary.iccProfile });
  }
  if (summary.pdfVersion) {
    rows.push({ label: 'PDF version', value: summary.pdfVersion, mono: true });
  }
  if (typeof summary.pageCount === 'number') {
    rows.push({ label: 'Pages', value: String(summary.pageCount), mono: true });
  }
  if (summary.pageSize) {
    rows.push({ label: 'Page dimensions', value: summary.pageSize, mono: true });
  }
  if (typeof summary.formFields === 'number') {
    rows.push({ label: 'Form fields', value: String(summary.formFields), mono: true });
  }
  if (typeof summary.encrypted === 'boolean') {
    rows.push({ label: 'Encrypted', value: summary.encrypted ? 'Yes' : 'No' });
  }
  if (summary.lastModified) {
    rows.push({
      label: 'File modified',
      value: new Date(summary.lastModified).toLocaleString(),
      mono: true,
    });
  }

  rows.push({ label: 'Magic header', value: summary.magicHex, mono: true });
  return rows;
}

export function Inspector({ item, keepOriginalName, onScrub }: InspectorProps) {
  const doneResult = item.status === 'done' ? item.result : undefined;
  const beforeInspection = doneResult ? doneResult.before : item.inspection;

  const [version, setVersion] = useState<'before' | 'after'>(doneResult ? 'after' : 'before');
  const [section, setSection] = useState<SectionTab>(() => {
    if (beforeInspection && beforeInspection.entries.length === 0 && !doneResult) {
      return 'details';
    }
    return 'metadata';
  });
  const [copiedKey, setCopiedKey] = useState<'json' | 'sha' | null>(null);

  const activeInspection =
    version === 'after' && doneResult ? doneResult.after : beforeInspection;

  const copyText = async (text: string, key: 'json' | 'sha') => {
    await navigator.clipboard.writeText(text);
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey(null), 1600);
  };

  const handleCopyJson = () => {
    if (!activeInspection) return;
    const payload = {
      fileName: item.file.name,
      summary: activeInspection.summary,
      metadata: Object.fromEntries(activeInspection.entries.map((e) => [e.key, e.value])),
      segments: activeInspection.segments,
    };
    void copyText(JSON.stringify(payload, null, 2), 'json');
  };

  const handleDownload = () => {
    if (!doneResult) return;
    const targetName = keepOriginalName ? item.file.name : doneResult.cleanFileName;
    downloadBlob(doneResult.cleanBlob, targetName);
  };

  const summaryRows = activeInspection ? buildSummaryPairs(activeInspection.summary) : [];
  const stripSegmentCount =
    activeInspection?.segments.filter((seg) => seg.action === 'strip').length ?? 0;

  return (
    <section className="inspector-card" aria-label="File inspector">
      <div className="inspector-head">
        <div className="inspector-head__left">
          <div className="inspector-thumb">
            {item.previewUrl ? (
              <img src={item.previewUrl} alt="" />
            ) : (
              <FileText size={20} strokeWidth={1.6} />
            )}
          </div>

          <div className="inspector-title-wrap">
            <h1 className="inspector-title" title={item.file.name}>
              {item.file.name}
            </h1>

            <div className="inspector-meta">
              {beforeInspection && beforeInspection.format !== 'unsupported' && (
                <span>{beforeInspection.format.toUpperCase()}</span>
              )}

              {beforeInspection?.summary.width && beforeInspection.summary.height && (
                <>
                  <span>&middot;</span>
                  <span>
                    {beforeInspection.summary.width} × {beforeInspection.summary.height}
                  </span>
                </>
              )}

              {typeof beforeInspection?.summary.pageCount === 'number' && (
                <>
                  <span>&middot;</span>
                  <span>
                    {beforeInspection.summary.pageCount}{' '}
                    {beforeInspection.summary.pageCount === 1 ? 'page' : 'pages'}
                  </span>
                </>
              )}

              <span>&middot;</span>

              {doneResult ? (
                <span className="size-change">
                  {formatBytes(doneResult.originalSize)}
                  <ArrowRight size={12} />
                  {formatBytes(doneResult.cleanSize)}
                  {doneResult.bytesRemoved > 0 && (
                    <span className="size-change__saved">
                      (-{formatBytes(doneResult.bytesRemoved)})
                    </span>
                  )}
                </span>
              ) : (
                <span>{formatBytes(item.file.size)}</span>
              )}
            </div>
          </div>
        </div>

        <div className="inspector-head__actions">
          {activeInspection && activeInspection.format !== 'unsupported' && (
            <button type="button" className="btn btn--secondary" onClick={handleCopyJson}>
              {copiedKey === 'json' ? <Check size={14} /> : <Copy size={14} />}
              {copiedKey === 'json' ? 'Copied' : 'Export JSON'}
            </button>
          )}

          {item.status === 'ready' && (
            <button
              type="button"
              className="btn btn--primary"
              onClick={() => onScrub(item.id)}
            >
              Clean metadata
            </button>
          )}

          {item.status === 'scrubbing' && (
            <button type="button" className="btn btn--primary" disabled>
              <Loader2 size={14} className="spin" />
              Cleaning...
            </button>
          )}

          {doneResult && (
            <button type="button" className="btn btn--primary" onClick={handleDownload}>
              <Download size={14} />
              Download clean file
            </button>
          )}
        </div>
      </div>

      {item.status !== 'inspecting' &&
        item.status !== 'error' &&
        activeInspection &&
        activeInspection.format !== 'unsupported' && (
          <div className="inspector-tabs-bar">
            <div className="tabs" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={section === 'metadata'}
                className={`tab ${section === 'metadata' ? 'tab--active' : ''}`}
                onClick={() => setSection('metadata')}
              >
                Metadata
                <span className="tab__count">{activeInspection.entries.length}</span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={section === 'details'}
                className={`tab ${section === 'details' ? 'tab--active' : ''}`}
                onClick={() => setSection('details')}
              >
                File &amp; Media
                <span className="tab__count">{summaryRows.length + 1}</span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={section === 'structure'}
                className={`tab ${section === 'structure' ? 'tab--active' : ''}`}
                onClick={() => setSection('structure')}
              >
                Structure
                <span className="tab__count">{activeInspection.segments.length}</span>
              </button>
            </div>

            {doneResult && (
              <div className="version-switch" role="group" aria-label="Version comparison">
                <button
                  type="button"
                  className={`version-switch__btn ${
                    version === 'after' ? 'version-switch__btn--active' : ''
                  }`}
                  onClick={() => setVersion('after')}
                >
                  Cleaned
                </button>
                <button
                  type="button"
                  className={`version-switch__btn ${
                    version === 'before' ? 'version-switch__btn--active' : ''
                  }`}
                  onClick={() => setVersion('before')}
                >
                  Original
                </button>
              </div>
            )}
          </div>
        )}

      <div className="inspector-body">
        {item.status === 'inspecting' && (
          <div className="state-row">
            <Loader2 size={16} className="spin" />
            <span>Reading file headers and metadata...</span>
          </div>
        )}

        {item.status === 'error' && (
          <div className="state-row state-row--error">
            <AlertCircle size={16} />
            <span>{item.error ?? 'Could not inspect this file.'}</span>
          </div>
        )}

        {item.status !== 'inspecting' &&
          item.status !== 'error' &&
          activeInspection &&
          activeInspection.format !== 'unsupported' && (
            <>
              {section === 'metadata' && (
                <MetadataTable
                  key={`${item.id}-${version}`}
                  inspection={activeInspection}
                  isAfterView={Boolean(doneResult && version === 'after')}
                />
              )}

              {section === 'details' && (
                <div className="details-panel">
                  <div className="spec-cards">
                    {summaryRows.map((row) => (
                      <div key={row.label} className="spec-item">
                        <span className="spec-item__label">{row.label}</span>
                        <span
                          className={`spec-item__value ${row.mono ? 'spec-item__value--mono' : ''}`}
                        >
                          {row.value}
                        </span>
                      </div>
                    ))}
                  </div>

                  <div className="hash-row">
                    <div className="hash-row__info">
                      <span className="spec-item__label">SHA-256 Checksum</span>
                      <code className="hash-row__code">{activeInspection.summary.sha256}</code>
                    </div>
                    <button
                      type="button"
                      className="btn btn--ghost btn--sm"
                      onClick={() => void copyText(activeInspection.summary.sha256, 'sha')}
                    >
                      {copiedKey === 'sha' ? <Check size={13} /> : <Copy size={13} />}
                      {copiedKey === 'sha' ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                </div>
              )}

              {section === 'structure' && (
                <div className="structure-panel">
                  <div className="structure-note">
                    {stripSegmentCount > 0
                      ? `${stripSegmentCount} metadata ${
                          stripSegmentCount === 1 ? 'segment' : 'segments'
                        } marked for lossless removal.`
                      : 'All segments in this binary are structural image or document data.'}
                  </div>

                  <div className="table-scroll">
                    <table className="clean-table">
                      <thead>
                        <tr>
                          <th>Segment</th>
                          <th>Purpose</th>
                          <th>Offset</th>
                          <th>Size</th>
                          <th className="col-cat">Action</th>
                        </tr>
                      </thead>
                      <tbody>
                        {activeInspection.segments.map((seg, idx) => (
                          <tr key={`${seg.name}-${seg.offset}-${idx}`}>
                            <td className="mono-cell">{seg.name}</td>
                            <td>{seg.description}</td>
                            <td className="mono-cell">
                              0x{seg.offset.toString(16).toUpperCase().padStart(4, '0')}
                            </td>
                            <td className="mono-cell">
                              {seg.size > 0 ? formatBytes(seg.size) : '—'}
                            </td>
                            <td className="col-cat">
                              <span
                                className={`pill ${
                                  seg.action === 'strip' ? 'pill--high' : 'pill--low'
                                }`}
                              >
                                {seg.action === 'strip' ? 'Strip' : 'Preserve'}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </>
          )}
      </div>
    </section>
  );
}