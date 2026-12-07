import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CardRow } from './components/CardRow';
import { CropEditor } from './components/CropEditor';
import { InstallBanner, InstallButton } from './components/InstallBanner';
import { SettingsPanel } from './components/SettingsPanel';
import { SheetPage } from './components/SheetPage';
import { detectCards, loadOpenCv } from './lib/detect';
import { defaultQuad, quadCenter } from './lib/geometry';
import { loadSource, makeFace, newId, releaseFace } from './lib/image';
import { buildSheets, computeGrid, PAPER_SIZES_MM, pagesInPrintOrder, resolveCopies } from './lib/layout';
import { DEFAULT_SETTINGS, downloadBlob, toFileName, usePersistentSettings } from './lib/settings';
import type { Card, Face, Quad, Side, SourceImage } from './lib/types';
import { alreadyReloadedFor, reloadForBuild, useNewerBuild } from './lib/updates';

const newCard = (n: number): Card => ({ id: newId(), label: `Card ${n}`, copies: 1, autoCopies: true });
const slotKey = (cardId: string, side: Side) => `${cardId}:${side}`;
const errorMessage = (err: unknown) => (err instanceof Error ? err.message : String(err));

interface EditTarget {
  cardId: string;
  side: Side;
}

export default function App() {
  const [settings, setSettings] = usePersistentSettings();
  const [cards, setCards] = useState<Card[]>(() => [newCard(1)]);
  const [busy, setBusy] = useState<Record<string, string>>({});
  const [editQueue, setEditQueue] = useState<EditTarget[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [exporting, setExporting] = useState<string | null>(null);
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const [fileName, setFileName] = useState('');
  const [defaultStem] = useState(() => `id-cards-${new Date().toISOString().slice(0, 10)}`);

  const cardsRef = useRef(cards);
  useEffect(() => {
    cardsRef.current = cards;
  }, [cards]);

  // A newer deploy exists: reload right away when nothing would be lost, otherwise ask.
  const newerBuild = useNewerBuild();
  const hasWork = cards.some((c) => c.front || c.back);
  const showUpdateBar = newerBuild !== null && (hasWork || alreadyReloadedFor(newerBuild));
  useEffect(() => {
    if (newerBuild && !hasWork && !alreadyReloadedFor(newerBuild)) {
      reloadForBuild(newerBuild);
    }
  }, [newerBuild, hasWork]);

  const aspect = settings.cardWidthMm / settings.cardHeightMm;
  const grid = useMemo(() => computeGrid(settings), [settings]);
  const sheets = useMemo(() => buildSheets(cards, settings), [cards, settings]);
  const cardMap = useMemo(() => new Map(cards.map((c) => [c.id, c])), [cards]);
  const paper = PAPER_SIZES_MM[settings.paper];
  const copies = useMemo(() => resolveCopies(cards, grid.perSheet), [cards, grid.perSheet]);
  const totalCopies = [...copies.values()].reduce((a, b) => a + b, 0);
  const missing = cards.flatMap((c) => (['front', 'back'] as const).filter((s) => !c[s]).map((s) => `${c.label} (${s})`));

  // Start fetching OpenCV in the background so the first auto-detect is quick.
  useEffect(() => {
    const idle = setTimeout(() => {
      loadOpenCv().catch((err) => console.warn('OpenCV failed to load; auto-detect disabled', err));
    }, 1500);
    return () => clearTimeout(idle);
  }, []);

  const updateCard = (cardId: string, update: (c: Card) => Card) => {
    setCards((cs) => cs.map((c) => (c.id === cardId ? update(c) : c)));
  };

  const setFace = (cardId: string, side: Side, face: Face | undefined) => {
    const old = cardsRef.current.find((c) => c.id === cardId)?.[side];
    if (old && old !== face) {
      releaseFace(old);
    }
    updateCard(cardId, (c) => ({ ...c, [side]: face }));
  };

  // Re-crop every face when the card size (aspect ratio / resolution) changes.
  const sizeKey = `${settings.cardWidthMm}x${settings.cardHeightMm}`;
  const lastSizeKey = useRef(sizeKey);
  useEffect(() => {
    if (lastSizeKey.current === sizeKey) {
      return;
    }
    lastSizeKey.current = sizeKey;
    const timer = setTimeout(() => {
      for (const card of cardsRef.current) {
        for (const side of ['front', 'back'] as const) {
          const face = card[side];
          if (face) {
            void makeFace(face.source, face.quad, settings).then((f) => setFace(card.id, side, f));
          }
        }
      }
    }, 400);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sizeKey]);

  const setSlotBusy = (key: string, message: string | null) => {
    setBusy((b) => {
      const next = { ...b };
      if (message) {
        next[key] = message;
      } else {
        delete next[key];
      }
      return next;
    });
  };

  const detectSafely = async (source: SourceImage, max: number): Promise<Quad[]> => {
    try {
      return await detectCards(source.canvas, aspect, max);
    } catch (err) {
      console.warn('Auto-detect failed', err);
      return [];
    }
  };

  const uploadFace = async (cardId: string, side: Side, file: File) => {
    const key = slotKey(cardId, side);
    setError(null);
    try {
      setSlotBusy(key, 'Reading image…');
      const source = await loadSource(file);
      setSlotBusy(key, 'Finding the card…');
      const [found] = await detectSafely(source, 1);
      const quad = found ?? defaultQuad(source.width, source.height, aspect);
      setFace(cardId, side, await makeFace(source, quad, settings));
      if (settings.reviewAfterUpload || !found) {
        setEditQueue((q) => [...q, { cardId, side }]);
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSlotBusy(key, null);
    }
  };

  /** A single scan/photo with both sides: the first card (top, then left) is the front. */
  const uploadBothSides = async (cardId: string, file: File) => {
    setError(null);
    const keys = [slotKey(cardId, 'front'), slotKey(cardId, 'back')];
    try {
      keys.forEach((k) => setSlotBusy(k, 'Reading image…'));
      const source = await loadSource(file);
      keys.forEach((k) => setSlotBusy(k, 'Finding both sides…'));
      const found = await detectSafely(source, 2);
      found.sort((a, b) => {
        const ca = quadCenter(a);
        const cb = quadCenter(b);
        const rowTolerance = source.height * 0.1;
        return Math.abs(ca.y - cb.y) > rowTolerance ? ca.y - cb.y : ca.x - cb.x;
      });
      const fallback = defaultQuad(source.width, source.height, aspect);
      setFace(cardId, 'front', await makeFace(source, found[0] ?? fallback, settings));
      setFace(cardId, 'back', await makeFace(source, found[1] ?? fallback, settings));
      const toReview: EditTarget[] = [];
      if (settings.reviewAfterUpload || found.length < 1) {
        toReview.push({ cardId, side: 'front' });
      }
      if (settings.reviewAfterUpload || found.length < 2) {
        toReview.push({ cardId, side: 'back' });
      }
      setEditQueue((q) => [...q, ...toReview]);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      keys.forEach((k) => setSlotBusy(k, null));
    }
  };

  // Queued edits whose face was removed meanwhile are skipped.
  const editing = editQueue.find((t) => cardMap.get(t.cardId)?.[t.side]);
  const editingFace = editing ? cardMap.get(editing.cardId)?.[editing.side] : undefined;
  const closeEditor = () => {
    setEditQueue((q) => q.filter((t) => t !== editing && cardsRef.current.some((c) => c.id === t.cardId && c[t.side])));
  };

  const applyCrop = async (quad: Quad) => {
    if (!editing || !editingFace) {
      return;
    }
    const target = editing;
    closeEditor();
    try {
      setFace(target.cardId, target.side, await makeFace(editingFace.source, quad, settings));
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  const addCard = () => setCards((cs) => [...cs, newCard(cs.length + 1)]);

  const removeCard = (cardId: string) => {
    const card = cardsRef.current.find((c) => c.id === cardId);
    releaseFace(card?.front);
    releaseFace(card?.back);
    setCards((cs) => cs.filter((c) => c.id !== cardId));
  };

  const runExport = async (label: string, task: () => Promise<void>) => {
    setError(null);
    setExporting(label);
    try {
      await task();
    } catch (err) {
      console.error(err);
      setError(`${label} failed: ${errorMessage(err)}`);
    } finally {
      setExporting(null);
    }
  };



  const downloadPdf = () =>
    runExport('PDF export', async () => {
      const { buildPdf } = await import('./lib/pdf');
      downloadBlob(await buildPdf(sheets, cards, settings), toFileName(fileName, defaultStem, 'pdf'));
    });

  const previewPdf = () =>
    runExport('PDF preview', async () => {
      const { buildPdf } = await import('./lib/pdf');
      const blob = await buildPdf(sheets, cards, settings);
      setPdfUrl((old) => {
        if (old) {
          URL.revokeObjectURL(old);
        }
        return URL.createObjectURL(blob);
      });
    });

  const downloadDocx = () =>
    runExport('Word export', async () => {
      const { buildDocx } = await import('./lib/docx');
      downloadBlob(await buildDocx(sheets, cards, settings), toFileName(fileName, defaultStem, 'docx'));
    });

  const canExport = sheets.length > 0 && cards.some((c) => c.front || c.back);
  const isDuplex = settings.mode !== 'single';
  const pageCount = pagesInPrintOrder(sheets).length;

  return (
    <>
      <div className="app">
        <header className="app-header">
          <div className="title-row">
            <h1>ID Card Print Sheet</h1>
            <InstallButton />
          </div>
          <p className="muted">
            Crop front &amp; back photos of ID cards, driving licences or any bank-card-sized card, and get a print-ready,
            double-sided sheet. Everything happens in your browser — images are never uploaded anywhere.
          </p>
        </header>

        {showUpdateBar && (
          <div className="update-bar" role="status">
            <span>
              A new version of this app is available.
              {hasWork && ' Reloading clears the cards you added, so download or print first if you need them.'}
            </span>
            <button type="button" className="primary" onClick={() => reloadForBuild(newerBuild)}>Reload</button>
          </div>
        )}

        {error && (
          <div className="alert" role="alert">
            {error}
            <button type="button" className="icon-btn" onClick={() => setError(null)} aria-label="Dismiss">✕</button>
          </div>
        )}

        <main className="layout">
          <div className="column">
            <h2 className="section-title">1. Cards</h2>
            {cards.map((card) => (
              <CardRow
                key={card.id}
                card={card}
                copies={copies.get(card.id) ?? 0}
                aspect={aspect}
                busy={(side) => busy[slotKey(card.id, side)]}
                canRemove={cards.length > 1}
                onFaceFile={(side, file) => void uploadFace(card.id, side, file)}
                onBothSidesFile={(file) => void uploadBothSides(card.id, file)}
                onEdit={(side) => setEditQueue((q) => [...q, { cardId: card.id, side }])}
                onRemoveFace={(side) => setFace(card.id, side, undefined)}
                onChange={(patch) => updateCard(card.id, (c) => ({ ...c, ...patch }))}
                onSwap={() => updateCard(card.id, (c) => ({ ...c, front: c.back, back: c.front }))}
                onRemove={() => removeCard(card.id)}
              />
            ))}
            <button type="button" className="add-card" onClick={addCard}>＋ Add another card</button>

            <h2 className="section-title">2. Layout</h2>
            <SettingsPanel
              settings={settings}
              grid={grid}
              onChange={(patch) => setSettings((s) => ({ ...s, ...patch }))}
              onReset={() => setSettings(DEFAULT_SETTINGS)}
            />
          </div>

          <div className="column preview-column">
            <h2 className="section-title">3. Preview &amp; print</h2>
            <div className="panel export-panel">
              <p className="summary">
                {totalCopies} card{totalCopies === 1 ? '' : 's'} → <strong>{sheets.length} sheet{sheets.length === 1 ? '' : 's'}</strong>
                {isDuplex && ` (${pageCount} pages, printed double-sided)`}
              </p>
              {missing.length > 0 && <p className="warn small">Missing images (will print blank): {missing.join(', ')}</p>}
              <label className="field file-name">
                <span>File name (optional, used for PDF and Word downloads)</span>
                <input
                  type="text"
                  value={fileName}
                  placeholder={defaultStem}
                  onChange={(e) => setFileName(e.target.value)}
                  autoComplete="off"
                  spellCheck={false}
                />
              </label>
              <div className="export-buttons">
                <button type="button" className="primary" onClick={() => window.print()} disabled={!canExport || !!exporting}>🖨️ Print</button>
                <button type="button" onClick={previewPdf} disabled={!canExport || !!exporting}>👁️ Preview PDF</button>
                <button type="button" onClick={downloadPdf} disabled={!canExport || !!exporting}>⬇️ PDF</button>
                <button type="button" onClick={downloadDocx} disabled={!canExport || !!exporting}>⬇️ Word</button>
              </div>
              {exporting && <p className="muted small"><span className="spinner" /> {exporting}…</p>}
              <details className="print-tips">
                <summary>Printing tips</summary>
                <ul>
                  <li>Set scale to <strong>100% / Actual size</strong> (not "Fit to page"), paper {settings.paper}.</li>
                  {isDuplex && (
                    <li>
                      Turn on <strong>two-sided printing, flip on {settings.flip} edge</strong>. For a printer without duplex, print odd
                      pages, put the stack back in, then print even pages.
                    </li>
                  )}
                  {settings.mode === 'side-by-side' && (
                    <li>Each row prints front | back on both sides, so every row gives you two complete cards to cut out.</li>
                  )}
                  <li>Do a test print and hold it up to the light: if the back is shifted, enter the shift under "Back side shift".</li>
                </ul>
              </details>
            </div>

            <div className="sheets">
              {sheets.length === 0 && <p className="muted">Add a card to see the print preview.</p>}
              {sheets.map((sheet, i) => (
                <div key={i} className={`sheet-pair${sheet.sideB ? '' : ' single'}`}>
                  <figure>
                    <figcaption>Sheet {i + 1}{isDuplex ? ' — side A (front of paper)' : ''}</figcaption>
                    <SheetPage cells={sheet.sideA} cards={cardMap} paper={paper} outline={settings.cutOutline} variant="preview" />
                  </figure>
                  {sheet.sideB && (
                    <figure>
                      <figcaption>Sheet {i + 1} — side B (back of paper)</figcaption>
                      <SheetPage cells={sheet.sideB} cards={cardMap} paper={paper} outline={settings.cutOutline} variant="preview" />
                    </figure>
                  )}
                </div>
              ))}
            </div>
          </div>
        </main>
      </div>

      <InstallBanner />

      {editing && editingFace && (
        <CropEditor
          key={`${editing.cardId}:${editing.side}:${editingFace.url}`}
          title={`${cardMap.get(editing.cardId)?.label} — ${editing.side}`}
          source={editingFace.source}
          initialQuad={editingFace.quad}
          aspect={aspect}
          onApply={(quad) => void applyCrop(quad)}
          onCancel={closeEditor}
        />
      )}

      {pdfUrl && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="PDF preview">
          <div className="modal pdf-modal">
            <header className="modal-header">
              <h2>PDF preview</h2>
              <a href={pdfUrl} target="_blank" rel="noreferrer">Open in new tab</a>
              <button
                type="button"
                className="icon-btn"
                onClick={() => {
                  URL.revokeObjectURL(pdfUrl);
                  setPdfUrl(null);
                }}
                aria-label="Close"
              >
                ✕
              </button>
            </header>
            <iframe src={pdfUrl} title="PDF preview" />
          </div>
        </div>
      )}

      {createPortal(
        <div className="print-root">
          <style>{`@page { size: ${paper.width}mm ${paper.height}mm; margin: 0; }`}</style>
          {pagesInPrintOrder(sheets).map((cells, i) => (
            <div key={i} className="print-page" style={{ width: `${paper.width}mm`, height: `${paper.height - 0.5}mm` }}>
              <SheetPage cells={cells} cards={cardMap} paper={paper} outline={settings.cutOutline} variant="print" />
            </div>
          ))}
        </div>,
        document.body,
      )}
    </>
  );
}
