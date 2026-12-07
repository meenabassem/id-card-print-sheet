export interface Point {
  x: number;
  y: number;
}

/** Four corners in source-image pixels, clockwise: top-left, top-right, bottom-right, bottom-left. */
export type Quad = [Point, Point, Point, Point];

export type Side = 'front' | 'back';

/** An uploaded photo/scan, normalised (EXIF-rotated, downscaled) into a canvas. */
export interface SourceImage {
  id: string;
  canvas: HTMLCanvasElement;
  url: string;
  width: number;
  height: number;
}

/** One cropped side of a card. */
export interface Face {
  source: SourceImage;
  quad: Quad;
  blob: Blob;
  url: string;
}

export interface Card {
  id: string;
  label: string;
  /** Manual number of copies; ignored while `autoCopies` is on. */
  copies: number;
  /** Share the free slots with other auto cards so the last sheet comes out full. */
  autoCopies: boolean;
  front?: Face;
  back?: Face;
}

export type PaperSize = 'A4' | 'Letter';

/**
 * - `side-by-side`: each row is [front | back]; the same sheet is printed on both sides of the paper,
 *   so every card ends up with its back printed behind it (two cut-out cards per row).
 * - `separate`: one side of the paper has all fronts, the other side all the matching backs.
 * - `single`: one-sided print, [front | back] per row (cut and glue / laminate).
 */
export type LayoutMode = 'side-by-side' | 'separate' | 'single';

/** Printer duplex setting: flip on long edge (most common) or short edge. */
export type FlipEdge = 'long' | 'short';

export interface Settings {
  paper: PaperSize;
  mode: LayoutMode;
  flip: FlipEdge;
  cardPreset: 'id1' | 'custom';
  cardWidthMm: number;
  cardHeightMm: number;
  gapMm: number;
  marginMm: number;
  /** Shift applied to the back side of the paper to compensate printer duplex misalignment. */
  backOffsetXMm: number;
  backOffsetYMm: number;
  cutOutline: boolean;
  reviewAfterUpload: boolean;
}
