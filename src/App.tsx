import { useCallback, useEffect, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import JSZip from 'jszip';
import {
  Check,
  ChevronDown,
  Download,
  FileText,
  Plus,
  Upload,
  X,
} from 'lucide-react';
import { inspectFile } from './engine/inspect';
import { scrubFile } from './engine/scrub';
import { DropZone } from './components/DropZone';
import { Inspector } from './components/Inspector';
import type { FileQueueItem } from './components/Inspector';
import { downloadBlob } from './utils/format';

const ACCEPTED_TYPES =
  '.jpg,.jpeg,.png,.webp,.pdf,image/jpeg,image/png,image/webp,application/pdf';

const FORMAT_DETAILS = [
  { format: 'JPEG', detail: 'Strips EXIF, GPS, XMP, IPTC & comments. Preserves pixels & orientation.' },
  { format: 'PNG', detail: 'Strips eXIf, tEXt, zTXt, iTXt & tIME chunks. Keeps color profiles.' },
  { format: 'WebP', detail: 'Strips RIFF EXIF & XMP chunks without re-encoding image frames.' },
  { format: 'PDF', detail: 'Clears document Info dictionary & catalog XMP metadata stream.' },
];

function createId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function fileSignature(file: File): string {
  return `${file.name}::${file.size}::${file.lastModified}::${file.type}`;
}

function deduplicateBatch(files: File[]): File[] {
  const seen = new Set<string>();
  const unique: File[] = [];
  for (const file of files) {
    const sig = fileSignature(file);
    if (!seen.has(sig)) {
      seen.add(sig);
      unique.push(file);
    }
  }
  return unique;
}

function getUniqueFileName(name: string, used: Set<string>): string {
  if (!used.has(name)) {
    used.add(name);
    return name;
  }
  const dot = name.lastIndexOf('.');
  const base = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot) : '';
  let counter = 2;
  let candidate = `${base}_${counter}${ext}`;
  while (used.has(candidate)) {
    counter++;
    candidate = `${base}_${counter}${ext}`;
  }
  used.add(candidate);
  return candidate;
}

function BrandMark() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 20 20"
      fill="none"
      aria-hidden="true"
      className="brand-mark"
    >
      <rect x="2" y="2" width="16" height="16" rx="4" stroke="currentColor" strokeWidth="1.6" />
      <path d="M6.5 7.5H13.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      <path d="M6.5 10.5H11" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      <path
        d="M6.5 13.5H9"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        opacity="0.45"
      />
    </svg>
  );
}

function GitHubIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z" />
    </svg>
  );
}

export default function App() {
  const [items, setItems] = useState<FileQueueItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [keepOriginalName, setKeepOriginalName] = useState(false);
  const [isZipping, setIsZipping] = useState(false);
  const [windowDragging, setWindowDragging] = useState(false);
  const [formatsOpen, setFormatsOpen] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const formatsMenuRef = useRef<HTMLDivElement>(null);
  const filesStoreRef = useRef<Record<string, File>>({});
  const previewUrlsRef = useRef<Set<string>>(new Set());
  const dragDepthRef = useRef(0);
  const lastBatchRef = useRef<{ sig: string; at: number }>({ sig: '', at: 0 });

  const revokeUrl = (url: string | null) => {
    if (!url) return;
    URL.revokeObjectURL(url);
    previewUrlsRef.current.delete(url);
  };

  useEffect(() => {
    const urls = previewUrlsRef.current;
    return () => {
      urls.forEach((url) => URL.revokeObjectURL(url));
      urls.clear();
    };
  }, []);

  useEffect(() => {
    if (!formatsOpen) return;

    const handlePointerDown = (e: MouseEvent) => {
      if (formatsMenuRef.current && !formatsMenuRef.current.contains(e.target as Node)) {
        setFormatsOpen(false);
      }
    };

    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFormatsOpen(false);
    };

    document.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleEscape);
    };
  }, [formatsOpen]);

  const addFiles = useCallback(async (rawFiles: File[]) => {
    dragDepthRef.current = 0;
    setWindowDragging(false);
    setFormatsOpen(false);

    const incomingFiles = deduplicateBatch(rawFiles);
    if (incomingFiles.length === 0) return;

    const batchSig = incomingFiles.map(fileSignature).join('|');
    const now = Date.now();
    if (lastBatchRef.current.sig === batchSig && now - lastBatchRef.current.at < 400) {
      return;
    }
    lastBatchRef.current = { sig: batchSig, at: now };

    const newEntries: FileQueueItem[] = incomingFiles.map((file, index) => {
      const normalizedFile =
        file.name && file.name.trim().length > 0
          ? file
          : new File([file], `pasted_${Date.now()}_${index}.png`, { type: file.type });

      const id = createId();
      const previewUrl = normalizedFile.type.startsWith('image/')
        ? URL.createObjectURL(normalizedFile)
        : null;

      filesStoreRef.current[id] = normalizedFile;
      if (previewUrl) previewUrlsRef.current.add(previewUrl);

      return {
        id,
        file: normalizedFile,
        previewUrl,
        status: 'inspecting',
      };
    });

    setItems((prev) => [...newEntries, ...prev]);
    setSelectedId(newEntries[0].id);

    await Promise.all(
      newEntries.map(async (entry) => {
        try {
          const bytes = new Uint8Array(await entry.file.arrayBuffer());
          const inspection = await inspectFile(bytes, {
            mimeType: entry.file.type,
            lastModified: entry.file.lastModified,
          });

          if (inspection.format === 'unsupported') {
            setItems((prev) =>
              prev.map((item) =>
                item.id === entry.id
                  ? {
                      ...item,
                      status: 'error',
                      inspection,
                      error: 'Unsupported format. Please choose a JPEG, PNG, WebP, or PDF file.',
                    }
                  : item,
              ),
            );
            return;
          }

          setItems((prev) =>
            prev.map((item) =>
              item.id === entry.id
                ? { ...item, status: 'ready', inspection }
                : item,
            ),
          );
        } catch (err) {
          const message = err instanceof Error ? err.message : 'Unable to read file';
          setItems((prev) =>
            prev.map((item) =>
              item.id === entry.id
                ? { ...item, status: 'error', error: message }
                : item,
            ),
          );
        }
      }),
    );
  }, []);

  useEffect(() => {
    const handlePaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA'].includes(target.tagName)) return;

      const clipboardFiles = e.clipboardData?.files;
      if (!clipboardFiles || clipboardFiles.length === 0) return;

      e.preventDefault();
      e.stopImmediatePropagation();
      void addFiles(Array.from(clipboardFiles));
    };

    const handleDragEnter = (e: DragEvent) => {
      if (!e.dataTransfer?.types.includes('Files')) return;
      e.preventDefault();
      dragDepthRef.current += 1;
      setWindowDragging(true);
    };

    const handleDragOver = (e: DragEvent) => {
      if (!e.dataTransfer?.types.includes('Files')) return;
      e.preventDefault();
    };

    const handleDragLeave = (e: DragEvent) => {
      if (!e.dataTransfer?.types.includes('Files')) return;
      e.preventDefault();
      dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
      if (dragDepthRef.current === 0) setWindowDragging(false);
    };

    const handleDrop = (e: DragEvent) => {
      if (!e.dataTransfer?.files?.length) return;
      e.preventDefault();
      dragDepthRef.current = 0;
      setWindowDragging(false);
      void addFiles(Array.from(e.dataTransfer.files));
    };

    window.addEventListener('paste', handlePaste);
    window.addEventListener('dragenter', handleDragEnter);
    window.addEventListener('dragover', handleDragOver);
    window.addEventListener('dragleave', handleDragLeave);
    window.addEventListener('drop', handleDrop);

    return () => {
      window.removeEventListener('paste', handlePaste);
      window.removeEventListener('dragenter', handleDragEnter);
      window.removeEventListener('dragover', handleDragOver);
      window.removeEventListener('dragleave', handleDragLeave);
      window.removeEventListener('drop', handleDrop);
    };
  }, [addFiles]);

  const activeItem = items.find((i) => i.id === selectedId) ?? items[0] ?? null;

  const handleScrubOne = useCallback(async (id: string) => {
    const file = filesStoreRef.current[id];
    if (!file) return;

    setItems((prev) =>
      prev.map((item) =>
        item.id === id && item.status === 'ready'
          ? { ...item, status: 'scrubbing' }
          : item,
      ),
    );

    try {
      const result = await scrubFile(file);
      setItems((prev) =>
        prev.map((item) =>
          item.id === id ? { ...item, status: 'done', result } : item,
        ),
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Cleaning failed';
      setItems((prev) =>
        prev.map((item) =>
          item.id === id ? { ...item, status: 'error', error: message } : item,
        ),
      );
    }
  }, []);

  const handleScrubAll = async () => {
    const readyIds = items
      .filter((item) => item.status === 'ready')
      .map((item) => item.id);
    await Promise.all(readyIds.map((id) => handleScrubOne(id)));
  };

  const handleDownloadZip = async () => {
    const completed = items.filter((item) => item.status === 'done' && item.result);
    if (completed.length === 0) return;

    if (completed.length === 1 && completed[0].result) {
      const name = keepOriginalName
        ? completed[0].file.name
        : completed[0].result.cleanFileName;
      downloadBlob(completed[0].result.cleanBlob, name);
      return;
    }

    setIsZipping(true);
    try {
      const zip = new JSZip();
      const usedNames = new Set<string>();

      for (const item of completed) {
        if (!item.result) continue;
        const preferred = keepOriginalName ? item.file.name : item.result.cleanFileName;
        zip.file(getUniqueFileName(preferred, usedNames), item.result.cleanBlob);
      }

      const zipBlob = await zip.generateAsync({ type: 'blob' });
      downloadBlob(zipBlob, `metawipe_${completed.length}_files.zip`);
    } finally {
      setIsZipping(false);
    }
  };

  const handleRemove = (id: string) => {
    setItems((prev) => {
      const idx = prev.findIndex((item) => item.id === id);
      const target = prev[idx];
      if (target) {
        revokeUrl(target.previewUrl);
        delete filesStoreRef.current[id];
      }
      const next = prev.filter((item) => item.id !== id);
      if (selectedId === id) {
        const fallback = next[Math.min(idx, next.length - 1)] ?? null;
        setSelectedId(fallback ? fallback.id : null);
      }
      return next;
    });
  };

  const handleClearAll = () => {
    items.forEach((item) => revokeUrl(item.previewUrl));
    filesStoreRef.current = {};
    dragDepthRef.current = 0;
    setWindowDragging(false);
    setItems([]);
    setSelectedId(null);
  };

  const handleAddInputChange = (e: ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files ? Array.from(e.target.files) : [];
    if (files.length > 0) void addFiles(files);
    e.target.value = '';
  };

  const readyCount = items.filter((i) => i.status === 'ready').length;
  const doneCount = items.filter((i) => i.status === 'done').length;

  return (
    <div className="app">
      <header className="nav">
        <div className="nav__inner">
          <button
            type="button"
            className="nav__brand"
            onClick={items.length > 0 ? handleClearAll : undefined}
            title={items.length > 0 ? 'Start over' : undefined}
          >
            <BrandMark />
            <span>Metawipe</span>
          </button>

          <div className="nav__right">
            {items.length === 0 ? (
              <>
                <div className="formats-menu" ref={formatsMenuRef}>
                  <button
                    type="button"
                    className={`btn btn--ghost ${formatsOpen ? 'btn--ghost-active' : ''}`}
                    aria-expanded={formatsOpen}
                    onClick={() => setFormatsOpen((prev) => !prev)}
                  >
                    Formats
                    <ChevronDown size={13} className={formatsOpen ? 'chevron-up' : ''} />
                  </button>

                  {formatsOpen && (
                    <div className="formats-popover" role="dialog" aria-label="Supported formats">
                      {FORMAT_DETAILS.map((item) => (
                        <div key={item.format} className="formats-popover__row">
                          <span className="formats-popover__tag">{item.format}</span>
                          <span className="formats-popover__desc">{item.detail}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <a
                  href="https://github.com/amanvite/metawipe"
                  target="_blank"
                  rel="noreferrer"
                  className="btn btn--ghost nav__link"
                >
                  <GitHubIcon />
                  GitHub
                </a>

                <span className="nav__divider" />

                <button
                  type="button"
                  className="btn btn--secondary"
                  onClick={() => fileInputRef.current?.click()}
                >
                  Open files
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  className="btn btn--ghost"
                  onClick={() => fileInputRef.current?.click()}
                >
                  <Plus size={14} />
                  Add files
                </button>

                <button
                  type="button"
                  className="btn btn--ghost"
                  onClick={handleClearAll}
                >
                  Clear
                </button>

                <span className="nav__divider" />

                <a
                  href="https://github.com/amanvite/metawipe"
                  target="_blank"
                  rel="noreferrer"
                  className="btn btn--ghost btn--icon-only"
                  aria-label="View source on GitHub"
                  title="GitHub"
                >
                  <GitHubIcon />
                </a>
              </>
            )}
          </div>
        </div>
      </header>

      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept={ACCEPTED_TYPES}
        onChange={handleAddInputChange}
        className="sr-only"
      />

      {items.length === 0 ? (
        <DropZone onFilesSelected={addFiles} />
      ) : (
        <main className="stage">
          <div className="stage__inner">
            {items.length > 1 && (
              <div className="batch-bar">
                <div className="file-strip" role="listbox" aria-label="Loaded files">
                  {items.map((item) => {
                    const isSelected = activeItem?.id === item.id;
                    return (
                      <div
                        key={item.id}
                        role="option"
                        aria-selected={isSelected}
                        tabIndex={0}
                        onClick={() => setSelectedId(item.id)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setSelectedId(item.id);
                          }
                        }}
                        className={`file-chip ${isSelected ? 'file-chip--active' : ''}`}
                      >
                        <div className="file-chip__thumb">
                          {item.previewUrl ? (
                            <img src={item.previewUrl} alt="" />
                          ) : (
                            <FileText size={13} strokeWidth={1.6} />
                          )}
                        </div>
                        <span className="file-chip__name" title={item.file.name}>
                          {item.file.name}
                        </span>
                        {item.status === 'done' && (
                          <Check size={12} strokeWidth={2.4} className="file-chip__done" />
                        )}
                        <button
                          type="button"
                          className="file-chip__close"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleRemove(item.id);
                          }}
                          aria-label={`Remove ${item.file.name}`}
                        >
                          <X size={12} />
                        </button>
                      </div>
                    );
                  })}
                </div>

                <div className="batch-bar__actions">
                  {readyCount > 1 && (
                    <button
                      type="button"
                      className="btn btn--secondary btn--sm"
                      onClick={() => void handleScrubAll()}
                    >
                      Clean all ({readyCount})
                    </button>
                  )}

                  {doneCount > 1 && (
                    <button
                      type="button"
                      className="btn btn--primary btn--sm"
                      disabled={isZipping}
                      onClick={() => void handleDownloadZip()}
                    >
                      <Download size={13} />
                      {isZipping ? 'Zipping...' : `Download ZIP (${doneCount})`}
                    </button>
                  )}
                </div>
              </div>
            )}

            {activeItem && (
              <Inspector
                key={`${activeItem.id}-${activeItem.status}`}
                item={activeItem}
                keepOriginalName={keepOriginalName}
                onScrub={(id) => void handleScrubOne(id)}
              />
            )}

            <div className="stage-footer">
              <label className="option-toggle">
                <input
                  type="checkbox"
                  checked={keepOriginalName}
                  onChange={(e) => setKeepOriginalName(e.target.checked)}
                />
                <span>Keep original filename on download</span>
              </label>

              <span className="stage-footer__hint">
                Drop more files anywhere or press Ctrl+V to paste
              </span>
            </div>
          </div>
        </main>
      )}

      {windowDragging && items.length > 0 && (
        <div className="drop-overlay" aria-hidden="true">
          <div className="drop-overlay__card">
            <Upload size={20} strokeWidth={1.6} />
            <span>Drop files to inspect</span>
          </div>
        </div>
      )}
    </div>
  );
}