import {
  Document,
  HeightRule,
  ImageRun,
  LineRuleType,
  Packer,
  Paragraph,
  Table,
  TableBorders,
  TableCell,
  TableLayoutType,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import { computeGrid, PAPER_SIZES_MM, pagesInPrintOrder, type Sheet } from './layout';
import type { Card, Settings } from './types';

const twips = (mm: number) => Math.round((mm * 1440) / 25.4);
/** docx's ImageRun sizes are in 96-dpi pixels. */
const px = (mm: number) => (mm * 96) / 25.4;

const tightParagraph = (children: (ImageRun | TextRun)[] = []) =>
  new Paragraph({
    children,
    spacing: { before: 0, after: 0 },
    // A tiny paragraph-mark font keeps Word from adding line height below the image.
    run: { size: 2 },
  });

/**
 * Word export mirroring the manual workflow: one borderless table per printed page, with spacer
 * columns/rows for the gap between cards, sized exactly in mm.
 */
export async function buildDocx(sheets: Sheet[], cards: Card[], settings: Settings): Promise<Blob> {
  const paper = PAPER_SIZES_MM[settings.paper];
  const grid = computeGrid(settings);
  const { cardWidthMm: w, cardHeightMm: h, gapMm: gap } = settings;
  const byId = new Map(cards.map((c) => [c.id, c]));
  const bytes = new Map<string, ArrayBuffer>();
  for (const card of cards) {
    for (const face of [card.front, card.back]) {
      if (face && !bytes.has(face.url)) {
        bytes.set(face.url, await face.blob.arrayBuffer());
      }
    }
  }

  const gridW = grid.cols * w + (grid.cols - 1) * gap;
  const columnWidths: number[] = [];
  for (let c = 0; c < grid.cols; c++) {
    if (c > 0) {
      columnWidths.push(twips(gap));
    }
    columnWidths.push(twips(w));
  }

  const pages = pagesInPrintOrder(sheets);
  const sections = pages.map((cells, pageIndex) => {
    const isBackSide = settings.mode !== 'single' && pageIndex % 2 === 1;
    const offsetX = isBackSide ? settings.backOffsetXMm : 0;
    const offsetY = isBackSide ? settings.backOffsetYMm : 0;
    const left = Math.max(0, grid.originX + offsetX);
    const top = Math.max(0, grid.originY + offsetY);

    const cellAt = (r: number, c: number) =>
      cells.find(
        (cell) =>
          Math.round((cell.x - offsetX - grid.originX) / (w + gap)) === c &&
          Math.round((cell.y - offsetY - grid.originY) / (h + gap)) === r,
      );

    const rows: TableRow[] = [];
    for (let r = 0; r < grid.rows; r++) {
      if (r > 0) {
        rows.push(
          new TableRow({
            height: { value: twips(gap), rule: HeightRule.EXACT },
            children: columnWidths.map((width) => new TableCell({ width: { size: width, type: WidthType.DXA }, children: [tightParagraph()] })),
          }),
        );
      }
      const children: TableCell[] = [];
      for (let c = 0; c < grid.cols; c++) {
        if (c > 0) {
          children.push(new TableCell({ width: { size: twips(gap), type: WidthType.DXA }, children: [tightParagraph()] }));
        }
        const cell = cellAt(r, c);
        const face = cell ? byId.get(cell.cardId)?.[cell.side] : undefined;
        const content = face
          ? tightParagraph([
              new ImageRun({ type: 'jpg', data: bytes.get(face.url)!, transformation: { width: px(w), height: px(h) } }),
            ])
          : tightParagraph();
        children.push(new TableCell({ width: { size: twips(w), type: WidthType.DXA }, children: [content] }));
      }
      rows.push(new TableRow({ height: { value: twips(h), rule: HeightRule.EXACT }, children }));
    }

    return {
      properties: {
        page: {
          size: { width: twips(paper.width), height: twips(paper.height) },
          margin: {
            top: twips(top),
            left: twips(left),
            right: twips(Math.max(0, paper.width - left - gridW)),
            // The table nearly fills the page; a zero bottom margin stops Word pushing the
            // mandatory paragraph after the table onto an extra blank page.
            bottom: 0,
            header: 0,
            footer: 0,
          },
        },
      },
      children: [
        new Table({
          rows,
          columnWidths,
          layout: TableLayoutType.FIXED,
          width: { size: twips(gridW), type: WidthType.DXA },
          borders: TableBorders.NONE,
          margins: { top: 0, bottom: 0, left: 0, right: 0 },
        }),
        new Paragraph({
          children: [new TextRun({ text: '', size: 2 })],
          spacing: { before: 0, after: 0, line: 20, lineRule: LineRuleType.EXACT },
        }),
      ],
    };
  });

  return Packer.toBlob(new Document({ sections }));
}
