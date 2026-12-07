import type { Point, Quad } from './types';

/** Solve the linear system A·x = b using Gaussian elimination with partial pivoting. */
function solveLinear(A: number[][], b: number[]): number[] {
  const n = b.length;
  const m = A.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++) {
      if (Math.abs(m[r][col]) > Math.abs(m[pivot][col])) {
        pivot = r;
      }
    }
    if (Math.abs(m[pivot][col]) < 1e-10) {
      throw new Error('The crop corners are degenerate (points overlap or are in a line).');
    }
    [m[col], m[pivot]] = [m[pivot], m[col]];
    for (let r = 0; r < n; r++) {
      if (r === col) {
        continue;
      }
      const factor = m[r][col] / m[col][col];
      for (let c = col; c <= n; c++) {
        m[r][c] -= factor * m[col][c];
      }
    }
  }
  return m.map((row, i) => row[n] / row[i]);
}

/** Perspective transform (8 coefficients, h33 = 1) mapping each `from[i]` onto `to[i]`. */
export function homography(from: Point[], to: Point[]): number[] {
  const A: number[][] = [];
  const b: number[] = [];
  for (let i = 0; i < 4; i++) {
    const { x, y } = from[i];
    const { x: u, y: v } = to[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]);
    b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]);
    b.push(v);
  }
  return solveLinear(A, b);
}

const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

/** Bilinear-sampled perspective warp of `quad` (in `src`) into an `outW`×`outH` rectangle. */
function warpImageData(src: ImageData, quad: Quad, outW: number, outH: number): ImageData {
  const rect: Point[] = [
    { x: 0, y: 0 },
    { x: outW, y: 0 },
    { x: outW, y: outH },
    { x: 0, y: outH },
  ];
  const h = homography(rect, quad);
  const out = new ImageData(outW, outH);
  const d = out.data;
  const s = src.data;
  const sw = src.width;
  const sh = src.height;

  let o = 0;
  for (let v = 0; v < outH; v++) {
    const py = v + 0.5;
    for (let u = 0; u < outW; u++) {
      const px = u + 0.5;
      const w = h[6] * px + h[7] * py + 1;
      const x = Math.min(Math.max((h[0] * px + h[1] * py + h[2]) / w - 0.5, 0), sw - 1);
      const y = Math.min(Math.max((h[3] * px + h[4] * py + h[5]) / w - 0.5, 0), sh - 1);
      const x0 = Math.floor(x);
      const y0 = Math.floor(y);
      const x1 = Math.min(x0 + 1, sw - 1);
      const y1 = Math.min(y0 + 1, sh - 1);
      const fx = x - x0;
      const fy = y - y0;
      const i00 = (y0 * sw + x0) * 4;
      const i10 = (y0 * sw + x1) * 4;
      const i01 = (y1 * sw + x0) * 4;
      const i11 = (y1 * sw + x1) * 4;
      for (let c = 0; c < 3; c++) {
        const top = s[i00 + c] + (s[i10 + c] - s[i00 + c]) * fx;
        const bottom = s[i01 + c] + (s[i11 + c] - s[i01 + c]) * fx;
        d[o + c] = top + (bottom - top) * fy;
      }
      d[o + 3] = 255;
      o += 4;
    }
  }
  return out;
}

/**
 * Crop + straighten a card out of `source`. When the card in the source is much larger than the
 * output, the source is first downscaled with the browser's smooth resampling to avoid aliasing.
 */
export function cropQuad(source: HTMLCanvasElement, quad: Quad, outW: number, outH: number): HTMLCanvasElement {
  const quadW = (dist(quad[0], quad[1]) + dist(quad[3], quad[2])) / 2;
  const quadH = (dist(quad[0], quad[3]) + dist(quad[1], quad[2])) / 2;
  const scale = Math.min(1, (1.25 * Math.max(outW / quadW, outH / quadH)));

  let work = source;
  let workQuad = quad;
  if (scale < 0.95) {
    work = document.createElement('canvas');
    work.width = Math.max(1, Math.round(source.width * scale));
    work.height = Math.max(1, Math.round(source.height * scale));
    const wctx = work.getContext('2d')!;
    wctx.imageSmoothingQuality = 'high';
    wctx.drawImage(source, 0, 0, work.width, work.height);
    workQuad = quad.map((p) => ({ x: p.x * scale, y: p.y * scale })) as Quad;
  }

  const srcData = work.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, work.width, work.height);
  const out = document.createElement('canvas');
  out.width = outW;
  out.height = outH;
  out.getContext('2d')!.putImageData(warpImageData(srcData, workQuad, outW, outH), 0, 0);
  return out;
}

/** Order 4 arbitrary points clockwise starting from the top-left one. */
export function orderQuad(points: Point[]): Quad {
  const cx = points.reduce((a, p) => a + p.x, 0) / points.length;
  const cy = points.reduce((a, p) => a + p.y, 0) / points.length;
  const sorted = [...points].sort(
    (a, b) => Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx),
  );
  let start = 0;
  for (let i = 1; i < 4; i++) {
    if (sorted[i].x + sorted[i].y < sorted[start].x + sorted[start].y) {
      start = i;
    }
  }
  return [0, 1, 2, 3].map((i) => sorted[(start + i) % 4]) as Quad;
}

/** Rotate which corner counts as "top-left", i.e. rotate the cropped output by 90°. */
export function rotateQuad(q: Quad, direction: 'cw' | 'ccw'): Quad {
  if (direction === 'cw') {
    return [q[3], q[0], q[1], q[2]];
  }
  return [q[1], q[2], q[3], q[0]];
}

/** Make sure the quad's top edge is its long edge, so the output is landscape like an ID card. */
export function landscapeQuad(q: Quad): Quad {
  const top = dist(q[0], q[1]) + dist(q[3], q[2]);
  const side = dist(q[0], q[3]) + dist(q[1], q[2]);
  return side > top ? rotateQuad(q, 'cw') : q;
}

/** A default crop: a card-shaped rectangle centred in the image. */
export function defaultQuad(width: number, height: number, aspect: number): Quad {
  let w = width * 0.8;
  let h = w / aspect;
  if (h > height * 0.8) {
    h = height * 0.8;
    w = h * aspect;
  }
  const x = (width - w) / 2;
  const y = (height - h) / 2;
  return [
    { x, y },
    { x: x + w, y },
    { x: x + w, y: y + h },
    { x, y: y + h },
  ];
}

export function fullImageQuad(width: number, height: number): Quad {
  return [
    { x: 0, y: 0 },
    { x: width, y: 0 },
    { x: width, y: height },
    { x: 0, y: height },
  ];
}

export function quadCenter(q: Quad): Point {
  return { x: (q[0].x + q[1].x + q[2].x + q[3].x) / 4, y: (q[0].y + q[1].y + q[2].y + q[3].y) / 4 };
}
