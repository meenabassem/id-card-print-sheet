import type { Card, PaperSize, Settings, Side } from './types';

export const PAPER_SIZES_MM: Record<PaperSize, { width: number; height: number }> = {
  A4: { width: 210, height: 297 },
  Letter: { width: 215.9, height: 279.4 },
};

/** ISO/IEC 7810 ID-1: national ID cards, driving licences, bank cards. */
export const ID1 = { width: 85.6, height: 53.98 };

export interface Cell {
  /** Position of the card on the page, in mm from the top-left corner. */
  x: number;
  y: number;
  width: number;
  height: number;
  cardId: string;
  side: Side;
}

export interface Sheet {
  /** Printed first. */
  sideA: Cell[];
  /** Printed on the back of the same paper; absent for single-sided layouts. */
  sideB?: Cell[];
}

export interface Grid {
  cols: number;
  rows: number;
  /** Top-left of the grid so that it is centred on the page (which keeps duplex mirroring exact). */
  originX: number;
  originY: number;
  /** Cards per sheet. */
  perSheet: number;
}

export function computeGrid(settings: Settings): Grid {
  const paper = PAPER_SIZES_MM[settings.paper];
  const { cardWidthMm: w, cardHeightMm: h, gapMm: gap, marginMm: margin } = settings;
  let cols = Math.max(0, Math.floor((paper.width - 2 * margin + gap) / (w + gap)));
  const rows = Math.max(0, Math.floor((paper.height - 2 * margin + gap) / (h + gap)));
  if (settings.mode !== 'separate') {
    // Front and back sit next to each other, so columns come in pairs.
    cols -= cols % 2;
  }
  const gridW = cols * w + Math.max(0, cols - 1) * gap;
  const gridH = rows * h + Math.max(0, rows - 1) * gap;
  const cells = cols * rows;
  return {
    cols,
    rows,
    originX: (paper.width - gridW) / 2,
    originY: (paper.height - gridH) / 2,
    perSheet: settings.mode === 'separate' ? cells : cells / 2,
  };
}

/**
 * Copies per card. Manual cards get what was set; "auto" cards (the default) split the remaining
 * slots between them so the last sheet is completely filled (each gets at least one).
 */
export function resolveCopies(cards: Card[], perSheet: number): Map<string, number> {
  const result = new Map<string, number>();
  const auto = cards.filter((c) => c.autoCopies);
  let manualTotal = 0;
  for (const card of cards) {
    if (!card.autoCopies) {
      result.set(card.id, Math.max(0, card.copies));
      manualTotal += Math.max(0, card.copies);
    }
  }
  if (auto.length === 0) {
    return result;
  }
  const slots = Math.max(1, perSheet);
  const target = Math.ceil((manualTotal + auto.length) / slots) * slots;
  const free = target - manualTotal;
  auto.forEach((card, i) => {
    result.set(card.id, Math.floor(free / auto.length) + (i < free % auto.length ? 1 : 0));
  });
  return result;
}

/** Card ids in print order, each repeated by its number of copies. */
export function expandCopies(cards: Card[], perSheet: number): string[] {
  const copies = resolveCopies(cards, perSheet);
  return cards.flatMap((c) => Array.from({ length: copies.get(c.id) ?? 0 }, () => c.id));
}

const opposite = (side: Side): Side => (side === 'front' ? 'back' : 'front');

/**
 * Build the printable sheets. The back of the paper is derived from the front: the cell at a given
 * position on side B shows the other face of whatever card sits behind it on side A. Behind-ness
 * depends on how the printer flips the paper (long edge mirrors columns, short edge mirrors rows).
 */
export function buildSheets(cards: Card[], settings: Settings): Sheet[] {
  const grid = computeGrid(settings);
  const items = expandCopies(cards, grid.perSheet);
  if (grid.perSheet <= 0 || items.length === 0) {
    return [];
  }

  const { cols, rows, originX, originY } = grid;
  const { cardWidthMm: w, cardHeightMm: h, gapMm: gap } = settings;
  const pos = (r: number, c: number) => ({ x: originX + c * (w + gap), y: originY + r * (h + gap), width: w, height: h });

  const sheets: Sheet[] = [];
  for (let start = 0; start < items.length; start += grid.perSheet) {
    const chunk = items.slice(start, start + grid.perSheet);
    // Side A content as a rows×cols matrix.
    const a: ({ cardId: string; side: Side } | null)[][] = Array.from({ length: rows }, () => Array(cols).fill(null));

    chunk.forEach((cardId, i) => {
      if (settings.mode === 'separate') {
        a[Math.floor(i / cols)][i % cols] = { cardId, side: 'front' };
      } else {
        const pairsPerRow = cols / 2;
        const r = Math.floor(i / pairsPerRow);
        const c = (i % pairsPerRow) * 2;
        a[r][c] = { cardId, side: 'front' };
        a[r][c + 1] = { cardId, side: 'back' };
      }
    });

    const sideA: Cell[] = [];
    const sideB: Cell[] = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const here = a[r][c];
        if (here) {
          sideA.push({ ...pos(r, c), ...here });
        }
        const behind = settings.flip === 'long' ? a[r][cols - 1 - c] : a[rows - 1 - r][c];
        if (behind) {
          sideB.push({
            ...pos(r, c),
            x: pos(r, c).x + settings.backOffsetXMm,
            y: pos(r, c).y + settings.backOffsetYMm,
            cardId: behind.cardId,
            side: opposite(behind.side),
          });
        }
      }
    }
    sheets.push(settings.mode === 'single' ? { sideA } : { sideA, sideB });
  }
  return sheets;
}

/** Pages in print order: sheet 1 side A, sheet 1 side B, sheet 2 side A, … */
export function pagesInPrintOrder(sheets: Sheet[]): Cell[][] {
  return sheets.flatMap((s) => (s.sideB ? [s.sideA, s.sideB] : [s.sideA]));
}
