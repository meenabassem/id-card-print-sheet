import { useState } from 'react';
import type { Face } from '../lib/types';

interface Props {
  label: string;
  face?: Face;
  busy?: string;
  aspect: number;
  onFile: (file: File) => void;
  onEdit: () => void;
  onRemove: () => void;
}

/** A button-looking label wrapping a hidden file input; `camera` opens the camera directly on phones. */
export function PickButton({ onFile, camera = false, title, className = '', children }: {
  onFile: (file: File) => void;
  camera?: boolean;
  title?: string;
  className?: string;
  children: React.ReactNode;
}) {
  const handle = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) {
      onFile(file);
    }
  };
  return (
    <label className={`pick-btn ${className}`} title={title}>
      <input type="file" accept="image/*" capture={camera ? 'environment' : undefined} hidden onChange={handle} />
      {children}
    </label>
  );
}

export function FaceSlot({ label, face, busy, aspect, onFile, onEdit, onRemove }: Props) {
  const [dragOver, setDragOver] = useState(false);

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    const file = Array.from(e.dataTransfer.files).find((f) => f.type.startsWith('image/'));
    if (file) {
      onFile(file);
    }
  };

  return (
    <div
      className={`face-slot${dragOver ? ' drag-over' : ''}`}
      onDragOver={(e) => {
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={onDrop}
    >
      <div className="face-label">{label}</div>
      <div className="face-box" style={{ aspectRatio: aspect }}>
        {busy && <div className="face-busy"><span className="spinner" />{busy}</div>}
        {!busy && face && (
          <button type="button" className="face-thumb" onClick={onEdit} title="Adjust crop">
            <img src={face.url} alt={`${label} side`} />
          </button>
        )}
        {!busy && !face && (
          <div className="face-empty">
            <PickButton onFile={onFile} camera>📷 Camera</PickButton>
            <PickButton onFile={onFile}>🖼️ Upload</PickButton>
            <span className="muted small">or drop an image</span>
          </div>
        )}
      </div>
      {face && !busy && (
        <div className="face-actions">
          <button type="button" onClick={onEdit}>✂️ Adjust</button>
          <PickButton onFile={onFile} camera title="Retake with camera">📷</PickButton>
          <PickButton onFile={onFile} title="Choose another image">🖼️</PickButton>
          <button type="button" onClick={onRemove} title="Remove" aria-label={`Remove ${label}`}>🗑️</button>
        </div>
      )}
    </div>
  );
}
