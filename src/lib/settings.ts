import { useEffect, useState } from 'react';
import { ID1 } from './layout';
import type { Settings } from './types';

export const DEFAULT_SETTINGS: Settings = {
  paper: 'A4',
  mode: 'single',
  flip: 'long',
  cardPreset: 'id1',
  cardWidthMm: ID1.width,
  cardHeightMm: ID1.height,
  gapMm: 3,
  marginMm: 5,
  backOffsetXMm: 0,
  backOffsetYMm: 0,
  cutOutline: false,
  reviewAfterUpload: true,
};

// v2: only stores values that differ from the defaults, so changed defaults reach existing users.
const STORAGE_KEY = 'id-print-settings-v2';

function load(): Settings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
    }
  } catch {
    // Ignore corrupted/blocked storage and fall back to defaults.
  }
  return DEFAULT_SETTINGS;
}

/** Settings that survive page reloads (stored only in this browser). */
export function usePersistentSettings() {
  const [settings, setSettings] = useState<Settings>(load);
  useEffect(() => {
    try {
      const changed = Object.fromEntries(
        Object.entries(settings).filter(([key, value]) => DEFAULT_SETTINGS[key as keyof Settings] !== value),
      );
      localStorage.setItem(STORAGE_KEY, JSON.stringify(changed));
    } catch {
      // Private mode etc. — not fatal.
    }
  }, [settings]);
  return [settings, setSettings] as const;
}

/** Turn user input into a safe file name with the given extension; falls back when empty. */
export function toFileName(input: string, fallback: string, extension: 'pdf' | 'docx'): string {
  const printable = [...input].filter((ch) => ch.charCodeAt(0) >= 32).join('');
  const stem = printable
    .trim()
    .replace(/\.(pdf|docx?)$/i, '')
    .replace(/[\\/:*?"<>|]/g, '-')
    .replace(/^\.+/, '')
    .trim();
  return `${stem || fallback}.${extension}`;
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
