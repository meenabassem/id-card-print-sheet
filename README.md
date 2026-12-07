# ID Card Print Sheet

Turn photos/scans of ID cards, driving licences (any ISO ID-1 / bank-card-sized card) into a print-ready,
double-sided sheet. It runs entirely in the browser, and images never leave the device.

**Live app:** https://meenabassem.github.io/id-card-print-sheet/

## Features

- Upload from the gallery, take a photo with the camera, or drag & drop. One scan with **both sides** on it also works.
- **Auto-detects** the card edges (OpenCV.js, lazy-loaded) and straightens perspective. The manual 4-corner crop
  editor has a magnifier, edge/whole-crop dragging and rotation.
- Layouts:
  - **Single-sided, front | back per row** (default): 5 fronts on the left, 5 backs on the right.
  - **Double-sided, front | back per row**: the same page is printed on both sides of the paper, so every row
    gives two complete cards.
  - **Double-sided, fronts on one side / backs on the other**: 10 cards per A4 sheet.
- Copies auto-fill the sheet by default. You can also set them manually per card.
- Supports long-edge and short-edge duplex flipping, and a back-side shift (mm) to correct printer misalignment.
- A4 or US Letter. Gap, margin and card size are configurable.
- Installable as an app (Chrome/Edge/Android "Install app", iPhone "Add to Home Screen"); phones get an install prompt.
- Live sheet preview, PDF preview, **Print** directly, or download **PDF** / **Word (.docx, borderless table)** with an optional custom file name.

## Develop

```bash
npm install
npm run dev            # http://localhost:5173
npm run dev -- --host  # also reachable from your phone on the same Wi-Fi
npm run build          # static site in dist/
```

`dist/` is a plain static site with relative asset paths, so it can be deployed to GitHub Pages or Firebase Hosting as is.
Every push to `main` builds and deploys to GitHub Pages via `.github/workflows/deploy-pages.yml`.

Caching: JS/CSS file names contain a content hash, so browsers cache them safely and never serve stale code.
Each build also publishes `version.json`. The app fetches it uncached on load, when the tab regains focus and
every 15 minutes. If a newer build is live, the page reloads itself, or shows a "Reload" bar when cards are
open so nothing is lost (`src/lib/updates.ts`).

## Code map

| File | Purpose |
| --- | --- |
| `src/lib/geometry.ts` | Homography + perspective warp, quad helpers |
| `src/lib/detect.ts` | Card detection with OpenCV.js |
| `src/lib/layout.ts` | Grid fitting, copies, duplex front/back mirroring |
| `src/lib/pdf.ts`, `src/lib/docx.ts` | Exporters (lazy-loaded) |
| `src/components/CropEditor.tsx` | Manual crop UI |
| `src/App.tsx` | State and wiring |
