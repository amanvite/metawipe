import { useRef, useState } from 'react';
import type { ChangeEvent, DragEvent } from 'react';
import { Eye, Layers, Shield, Upload } from 'lucide-react';

interface DropZoneProps {
  onFilesSelected: (files: File[]) => void;
}

const ACCEPTED_TYPES =
  '.jpg,.jpeg,.png,.webp,.pdf,image/jpeg,image/png,image/webp,application/pdf';

export function DropZone({ onFilesSelected }: DropZoneProps) {
  const [isDragging, setIsDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (!isDragging) setIsDragging(true);
  };

  const handleDragLeave = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    const files = Array.from(e.dataTransfer.files);
    if (files.length > 0) onFilesSelected(files);
  };

  const handleInputChange = (e: ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files ? Array.from(e.target.files) : [];
    if (files.length > 0) onFilesSelected(files);
    e.target.value = '';
  };

  return (
    <main className="landing">
      <div className="landing__container">
        <div className="landing__intro">
          <h1 className="landing__title">Remove hidden metadata from your files.</h1>
          <p className="landing__subtitle">
            Inspect GPS locations, device signatures, and document properties, then strip them
            cleanly without re-encoding.
          </p>
        </div>

        <div
          role="button"
          tabIndex={0}
          onClick={() => inputRef.current?.click()}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              inputRef.current?.click();
            }
          }}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          className={`upload-canvas ${isDragging ? 'upload-canvas--active' : ''}`}
        >
          <input
            ref={inputRef}
            type="file"
            multiple
            accept={ACCEPTED_TYPES}
            onChange={handleInputChange}
            className="sr-only"
          />

          <div className="upload-canvas__icon">
            <Upload size={20} strokeWidth={1.6} />
          </div>

          <p className="upload-canvas__heading">Drop files here, or browse your computer</p>
          <p className="upload-canvas__hint">
            Supports JPEG, PNG, WebP, and PDF &middot; Paste directly with Ctrl+V
          </p>

          <span className="btn btn--primary upload-canvas__cta">Select files</span>
        </div>

        <div className="principles">
          <div className="principle">
            <Layers size={16} strokeWidth={1.6} className="principle__icon" />
            <h2 className="principle__title">Lossless by default</h2>
            <p className="principle__body">
              Removes metadata segments directly from the file structure so image quality and PDF
              layout stay untouched.
            </p>
          </div>

          <div className="principle">
            <Shield size={16} strokeWidth={1.6} className="principle__icon" />
            <h2 className="principle__title">Stays on your device</h2>
            <p className="principle__body">
              Everything runs inside your browser tab. Your files are never uploaded, stored, or
              logged anywhere.
            </p>
          </div>

          <div className="principle">
            <Eye size={16} strokeWidth={1.6} className="principle__icon" />
            <h2 className="principle__title">Full before &amp; after audit</h2>
            <p className="principle__body">
              Review every hidden tag before stripping, then verify the cleaned file against a
              fresh scan.
            </p>
          </div>
        </div>
      </div>
    </main>
  );
}