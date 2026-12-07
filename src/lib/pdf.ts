import { jsPDF } from 'jspdf';
import { pagesInPrintOrder, type Sheet } from './layout';
import type { Card, Settings } from './types';

export async function buildPdf(sheets: Sheet[], cards: Card[], settings: Settings): Promise<Blob> {
  const doc = new jsPDF({
    unit: 'mm',
    format: settings.paper === 'A4' ? 'a4' : 'letter',
    orientation: 'portrait',
    compress: true,
  });
  const byId = new Map(cards.map((c) => [c.id, c]));
  const bytes = new Map<string, Uint8Array>();

  const pages = pagesInPrintOrder(sheets);
  for (let i = 0; i < pages.length; i++) {
    if (i > 0) {
      doc.addPage();
    }
    for (const cell of pages[i]) {
      const face = byId.get(cell.cardId)?.[cell.side];
      if (face) {
        if (!bytes.has(face.url)) {
          bytes.set(face.url, new Uint8Array(await face.blob.arrayBuffer()));
        }
        // The alias makes jsPDF embed each image once even when it is used on many cells.
        doc.addImage(bytes.get(face.url)!, 'JPEG', cell.x, cell.y, cell.width, cell.height, face.url, 'NONE');
      }
      if (settings.cutOutline) {
        doc.setDrawColor(170);
        doc.setLineWidth(0.1);
        doc.rect(cell.x, cell.y, cell.width, cell.height);
      }
    }
  }
  return doc.output('blob');
}
