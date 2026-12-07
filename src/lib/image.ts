import { cropQuad } from './geometry';
import type { Face, Quad, Settings, SourceImage } from './types';

/** Long-edge limit for stored sources: plenty for a 300 dpi card crop, keeps memory sane on phones. */
const MAX_SOURCE_SIZE = 3200;
/** Output resolution of a cropped card, in pixels per mm (~356 dpi). */
const PX_PER_MM = 14;

export const newId = () => Math.random().toString(36).slice(2, 10);

function canvasToBlob(canvas: HTMLCanvasElement, quality = 0.92): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not encode image'))), 'image/jpeg', quality);
  });
}

function loadImageElement(file: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('This file could not be opened as an image. Try a JPG or PNG.'));
    };
    img.src = url;
  });
}

/** Decode an uploaded file (browsers apply EXIF rotation) into a downscaled canvas. */
export async function loadSource(file: Blob): Promise<SourceImage> {
  const img = await loadImageElement(file);
  const scale = Math.min(1, MAX_SOURCE_SIZE / Math.max(img.naturalWidth, img.naturalHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(img.naturalWidth * scale);
  canvas.height = Math.round(img.naturalHeight * scale);
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  const blob = await canvasToBlob(canvas, 0.9);
  return { id: newId(), canvas, url: URL.createObjectURL(blob), width: canvas.width, height: canvas.height };
}

export function cardPixelSize(settings: Pick<Settings, 'cardWidthMm' | 'cardHeightMm'>) {
  return {
    width: Math.round(settings.cardWidthMm * PX_PER_MM),
    height: Math.round(settings.cardHeightMm * PX_PER_MM),
  };
}

export async function makeFace(
  source: SourceImage,
  quad: Quad,
  settings: Pick<Settings, 'cardWidthMm' | 'cardHeightMm'>,
): Promise<Face> {
  const { width, height } = cardPixelSize(settings);
  const blob = await canvasToBlob(cropQuad(source.canvas, quad, width, height));
  return { source, quad, blob, url: URL.createObjectURL(blob) };
}

export function releaseFace(face: Face | undefined) {
  if (face) {
    URL.revokeObjectURL(face.url);
  }
}
