import { landscapeQuad, orderQuad, quadCenter } from './geometry';
import type { Point, Quad } from './types';
import { STALE_ASSET_EVENT } from './updates';
// Imported as a URL, not as a module: OpenCV.js is a UMD script, and running it through the
// bundler's CommonJS interop breaks the Promise it exports in production builds. Loaded as a
// classic <script>, it sets `window.cv` exactly as OpenCV intends.
import opencvUrl from '@techstark/opencv-js/dist/opencv.js?url';

/* OpenCV.js has no usable typings for this build; keep `any` contained in this file. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type CV = any;

let cvPromise: Promise<{ cv: CV }> | null = null;

function loadScript(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = src;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => {
      script.remove();
      // Usually means this page is from an older deploy whose files were replaced.
      window.dispatchEvent(new Event(STALE_ASSET_EVENT));
      reject(new Error('Could not download OpenCV.js'));
    };
    document.head.appendChild(script);
  });
}

/** Lazily download + initialise OpenCV.js (~13 MB, cached by the browser afterwards). */
export function loadOpenCv(): Promise<{ cv: CV }> {
  if (!cvPromise) {
    cvPromise = (async () => {
      await loadScript(opencvUrl);
      const cvGlobal: CV = (window as unknown as { cv?: CV }).cv;
      if (!cvGlobal) {
        throw new Error('OpenCV.js loaded but did not initialise');
      }
      // The value is wrapped in an object on purpose: the emscripten module can be "thenable",
      // and resolving a promise with it directly can hang.
      if (cvGlobal instanceof Promise) {
        return { cv: await cvGlobal };
      }
      if (cvGlobal.Mat) {
        return { cv: cvGlobal };
      }
      await new Promise<void>((resolve) => {
        cvGlobal.onRuntimeInitialized = () => resolve();
      });
      return { cv: cvGlobal };
    })();
    cvPromise.catch(() => {
      cvPromise = null;
    });
  }
  return cvPromise;
}

interface Candidate {
  quad: Quad;
  score: number;
}

const MAX_DETECT_SIZE = 1000;

function polygonArea(q: Point[]): number {
  let a = 0;
  for (let i = 0; i < q.length; i++) {
    const p = q[i];
    const n = q[(i + 1) % q.length];
    a += p.x * n.y - n.x * p.y;
  }
  return Math.abs(a) / 2;
}

function insideConvex(q: Quad, p: Point): boolean {
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const a = q[i];
    const b = q[(i + 1) % 4];
    const cross = (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
    const s = Math.sign(cross);
    if (s !== 0) {
      if (sign !== 0 && s !== sign) {
        return false;
      }
      sign = s;
    }
  }
  return true;
}

function rotatedRectCorners(rect: { center: Point; size: { width: number; height: number }; angle: number }): Point[] {
  const a = (rect.angle * Math.PI) / 180;
  const cos = Math.cos(a);
  const sin = Math.sin(a);
  const hw = rect.size.width / 2;
  const hh = rect.size.height / 2;
  return [
    [-hw, -hh],
    [hw, -hh],
    [hw, hh],
    [-hw, hh],
  ].map(([x, y]) => ({ x: rect.center.x + x * cos - y * sin, y: rect.center.y + x * sin + y * cos }));
}

function collectCandidates(cv: CV, binary: CV, imageArea: number, aspect: number, out: Candidate[]) {
  const contours = new cv.MatVector();
  const hierarchy = new cv.Mat();
  // RETR_LIST also returns inner contours: when background texture touches the card's edge, the
  // outer contour gets messy but the inside of the edge ring is still a clean card outline.
  cv.findContours(binary, contours, hierarchy, cv.RETR_LIST, cv.CHAIN_APPROX_NONE);
  const target = Math.max(aspect, 1 / aspect);

  for (let i = 0; i < contours.size(); i++) {
    const cnt = contours.get(i);
    const contourArea = cv.contourArea(cnt);
    const fraction = contourArea / imageArea;
    if (fraction < 0.03 || fraction > 0.97) {
      cnt.delete();
      continue;
    }

    let points: Point[] | null = null;
    let quality = 1;
    const hull = new cv.Mat();
    cv.convexHull(cnt, hull, false, true);
    const approx = new cv.Mat();
    const perimeter = cv.arcLength(hull, true);
    // Simplify the hull progressively until it becomes a quadrilateral (rounded corners need a bit more).
    for (const eps of [0.02, 0.03, 0.045]) {
      cv.approxPolyDP(hull, approx, eps * perimeter, true);
      if (approx.rows <= 4) {
        break;
      }
    }
    if (approx.rows === 4) {
      const d = approx.data32S;
      points = [0, 1, 2, 3].map((k) => ({ x: d[k * 2], y: d[k * 2 + 1] }));
      // A hull that is much bigger than the contour means the shape was not a solid card outline.
      quality = Math.min(1, contourArea / polygonArea(points) + 0.15);
    } else {
      // Rounded corners / noisy edges: fall back to the minimum bounding rotated rectangle,
      // but only when the contour actually fills it (i.e. it is card-shaped).
      const rect = cv.minAreaRect(cnt);
      const box = rotatedRectCorners(rect);
      if (contourArea / polygonArea(box) > 0.85) {
        points = box;
        quality = 0.85;
      }
    }
    approx.delete();
    hull.delete();
    if (!points) {
      cnt.delete();
      continue;
    }
    const contourPoints: Point[] = [];
    const raw = cnt.data32S;
    for (let k = 0; k < raw.length; k += 2) {
      contourPoints.push({ x: raw[k], y: raw[k + 1] });
    }
    cnt.delete();

    const quad = landscapeQuad(refineCorners(orderQuad(points), contourPoints));
    const w = Math.hypot(quad[1].x - quad[0].x, quad[1].y - quad[0].y);
    const h = Math.hypot(quad[3].x - quad[0].x, quad[3].y - quad[0].y);
    const ratio = w / Math.max(h, 1);
    const aspectScore = Math.exp(-(((ratio - target) / 0.35) ** 2));
    if (aspectScore < 0.2) {
      continue;
    }
    out.push({ quad, score: polygonArea(quad) / imageArea * aspectScore * quality });
  }
  contours.delete();
  hierarchy.delete();
}

/** Least-squares line (point + unit direction) through points, via principal component. */
function fitLine(points: Point[]): { p: Point; d: Point } {
  const cx = points.reduce((a, q) => a + q.x, 0) / points.length;
  const cy = points.reduce((a, q) => a + q.y, 0) / points.length;
  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  for (const q of points) {
    sxx += (q.x - cx) ** 2;
    syy += (q.y - cy) ** 2;
    sxy += (q.x - cx) * (q.y - cy);
  }
  const angle = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  return { p: { x: cx, y: cy }, d: { x: Math.cos(angle), y: Math.sin(angle) } };
}

function intersect(l1: { p: Point; d: Point }, l2: { p: Point; d: Point }): Point | null {
  const det = l1.d.x * l2.d.y - l1.d.y * l2.d.x;
  if (Math.abs(det) < 1e-6) {
    return null;
  }
  const t = ((l2.p.x - l1.p.x) * l2.d.y - (l2.p.y - l1.p.y) * l2.d.x) / det;
  return { x: l1.p.x + t * l1.d.x, y: l1.p.y + t * l1.d.y };
}

/**
 * Cards have rounded corners, so polygon vertices land on the curve, slightly inside the card.
 * Fit a straight line to the middle part of each edge and use the line intersections instead.
 */
function refineCorners(quad: Quad, contour: Point[]): Quad {
  const lines = quad.map((a, i) => {
    const b = quad[(i + 1) % 4];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const dir = { x: (b.x - a.x) / len, y: (b.y - a.y) / len };
    const tolerance = Math.max(3, len * 0.03);
    const onEdge = contour.filter((p) => {
      const along = ((p.x - a.x) * dir.x + (p.y - a.y) * dir.y) / len;
      const across = Math.abs((p.x - a.x) * dir.y - (p.y - a.y) * dir.x);
      return along > 0.15 && along < 0.85 && across < tolerance;
    });
    return { line: onEdge.length >= 8 ? fitLine(onEdge) : null, len };
  });
  return quad.map((corner, i) => {
    const prev = lines[(i + 3) % 4];
    const next = lines[i];
    if (!prev.line || !next.line) {
      return corner;
    }
    const p = intersect(prev.line, next.line);
    // Reject wild intersections (e.g. nearly parallel lines on a bad contour).
    if (!p || Math.hypot(p.x - corner.x, p.y - corner.y) > 0.1 * Math.min(prev.len, next.len)) {
      return corner;
    }
    return p;
  }) as Quad;
}

/**
 * Pixels whose colour differs clearly from the background colour (median of the image border).
 * Returns a 0/255 mask the size of the canvas.
 */
function backgroundDifferenceMask(canvas: HTMLCanvasElement): Uint8Array {
  const { width, height } = canvas;
  const { data } = canvas.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, width, height);
  const band = Math.max(2, Math.round(Math.min(width, height) * 0.02));
  const samples: number[][] = [[], [], []];
  const sample = (x: number, y: number) => {
    const i = (y * width + x) * 4;
    samples[0].push(data[i]);
    samples[1].push(data[i + 1]);
    samples[2].push(data[i + 2]);
  };
  for (let y = 0; y < height; y += 2) {
    for (let x = 0; x < width; x += 2) {
      if (x < band || y < band || x >= width - band || y >= height - band) {
        sample(x, y);
      }
    }
  }
  const median = samples.map((values) => {
    values.sort((a, b) => a - b);
    return values[Math.floor(values.length / 2)] ?? 0;
  });
  // How noisy/textured the background is (median absolute deviation, worst channel):
  // a clean scanner bed allows a low threshold, a wooden table needs a higher one.
  const spread = Math.max(
    ...samples.map((values, c) => {
      const deviations = values.map((v) => Math.abs(v - median[c])).sort((a, b) => a - b);
      return deviations[Math.floor(deviations.length * 0.75)] ?? 0;
    }),
  );
  const threshold = Math.min(45, Math.max(16, spread * 3 + 12));
  const mask = new Uint8Array(width * height);
  for (let p = 0, i = 0; p < mask.length; p++, i += 4) {
    const diff = Math.max(
      Math.abs(data[i] - median[0]),
      Math.abs(data[i + 1] - median[1]),
      Math.abs(data[i + 2] - median[2]),
    );
    mask[p] = diff > threshold ? 255 : 0;
  }
  return mask;
}

/**
 * Find up to `max` card-shaped quadrilaterals in an image, best first.
 * Returns corners in the source canvas' pixel space.
 */
export async function detectCards(source: HTMLCanvasElement, aspect: number, max = 2): Promise<Quad[]> {
  const { cv } = await loadOpenCv();

  const scale = Math.min(1, MAX_DETECT_SIZE / Math.max(source.width, source.height));
  const small = document.createElement('canvas');
  small.width = Math.round(source.width * scale);
  small.height = Math.round(source.height * scale);
  small.getContext('2d')!.drawImage(source, 0, 0, small.width, small.height);

  const mats: CV[] = [];
  const track = <T,>(m: T): T => {
    mats.push(m);
    return m;
  };

  const candidates: Candidate[] = [];
  const imageArea = small.width * small.height;
  try {
    const rgba = track(cv.imread(small));
    const blurredRgba = track(new cv.Mat());
    cv.GaussianBlur(rgba, blurredRgba, new cv.Size(5, 5), 0);
    const gray = track(new cv.Mat());
    cv.cvtColor(blurredRgba, gray, cv.COLOR_RGBA2GRAY);
    const kernel = track(cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(5, 5)));
    const bigKernel = track(cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(9, 9)));

    const closeAndCollect = (binary: CV, k: CV = kernel) => {
      cv.morphologyEx(binary, binary, cv.MORPH_CLOSE, k);
      collectCandidates(cv, binary, imageArea, aspect, candidates);
    };

    // 1) "Not background" mask: great for scans and plain tables, even for pale cards.
    const bgMask = track(new cv.Mat(small.height, small.width, cv.CV_8UC1));
    bgMask.data.set(backgroundDifferenceMask(small));
    cv.morphologyEx(bgMask, bgMask, cv.MORPH_OPEN, kernel);
    closeAndCollect(bgMask, bigKernel);

    // 2) Grayscale edges: photos on most backgrounds.
    for (const [lo, hi] of [[30, 100], [60, 180]]) {
      const edges = track(new cv.Mat());
      cv.Canny(gray, edges, lo, hi);
      cv.dilate(edges, edges, kernel);
      closeAndCollect(edges);
    }

    // 3) Per-colour-channel edges: card edges that are only visible as a colour change.
    const channels = track(new cv.MatVector());
    cv.split(blurredRgba, channels);
    const colorEdges = track(cv.Mat.zeros(small.height, small.width, cv.CV_8UC1));
    for (let c = 0; c < 3; c++) {
      const channel = channels.get(c);
      const e = new cv.Mat();
      cv.Canny(channel, e, 40, 120);
      cv.bitwise_or(colorEdges, e, colorEdges);
      e.delete();
      channel.delete();
    }
    cv.dilate(colorEdges, colorEdges, kernel);
    closeAndCollect(colorEdges);

    // 4) Otsu threshold: high-contrast card vs background.
    for (const type of [cv.THRESH_BINARY, cv.THRESH_BINARY_INV]) {
      const bin = track(new cv.Mat());
      cv.threshold(gray, bin, 0, 255, type + cv.THRESH_OTSU);
      closeAndCollect(bin);
    }
  } finally {
    for (const m of mats) {
      m.delete();
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  const picked: Quad[] = [];
  for (const c of candidates) {
    const center = quadCenter(c.quad);
    const overlaps = picked.some((p) => insideConvex(p, center) || insideConvex(c.quad, quadCenter(p)));
    if (!overlaps) {
      picked.push(c.quad);
    }
    if (picked.length >= max) {
      break;
    }
  }

  // A second "card" much smaller than the first is usually noise (a logo, a photo on the card...).
  const result = picked.filter((q, i) => i === 0 || polygonArea(q) > polygonArea(picked[0]) * 0.5);
  return result.map((q) => q.map((p) => ({ x: p.x / scale, y: p.y / scale })) as Quad);
}
