import { ID1 } from '../lib/layout';
import type { Grid } from '../lib/layout';
import type { Settings } from '../lib/types';

interface Props {
  settings: Settings;
  grid: Grid;
  onChange: (patch: Partial<Settings>) => void;
  onReset: () => void;
}

function NumberField({ label, value, step = 0.5, min, max, onChange }: {
  label: string;
  value: number;
  step?: number;
  min?: number;
  max?: number;
  onChange: (v: number) => void;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      <input
        type="number"
        value={value}
        step={step}
        min={min}
        max={max}
        onChange={(e) => {
          const v = Number(e.target.value);
          if (Number.isFinite(v)) {
            onChange(v);
          }
        }}
      />
    </label>
  );
}

export function SettingsPanel({ settings, grid, onChange, onReset }: Props) {
  const isId1 = settings.cardPreset === 'id1';
  return (
    <details className="panel settings" open>
      <summary>Layout &amp; print settings</summary>
      <div className="settings-grid">
        <label className="field">
          <span>Paper</span>
          <select value={settings.paper} onChange={(e) => onChange({ paper: e.target.value as Settings['paper'] })}>
            <option value="A4">A4 (210 × 297 mm)</option>
            <option value="Letter">US Letter</option>
          </select>
        </label>

        <label className="field wide">
          <span>Layout</span>
          <select value={settings.mode} onChange={(e) => onChange({ mode: e.target.value as Settings['mode'] })}>
            <option value="side-by-side">Double-sided: front | back in each row (same page on both sides)</option>
            <option value="separate">Double-sided: all fronts on one side, backs on the other</option>
            <option value="single">Single-sided: front | back in each row</option>
          </select>
        </label>

        {settings.mode !== 'single' && (
          <label className="field">
            <span>Printer flips on</span>
            <select value={settings.flip} onChange={(e) => onChange({ flip: e.target.value as Settings['flip'] })}>
              <option value="long">Long edge (default)</option>
              <option value="short">Short edge</option>
            </select>
          </label>
        )}

        <label className="field">
          <span>Card size</span>
          <select
            value={isId1 ? 'id1' : 'custom'}
            onChange={(e) => {
              if (e.target.value === 'id1') {
                onChange({ cardPreset: 'id1', cardWidthMm: ID1.width, cardHeightMm: ID1.height });
              } else {
                onChange({ cardPreset: 'custom' });
              }
            }}
          >
            <option value="id1">ID card / licence (85.6 × 54 mm)</option>
            <option value="custom">Custom</option>
          </select>
        </label>
        {!isId1 && (
          <>
            <NumberField label="Card width (mm)" value={settings.cardWidthMm} min={20} max={200} onChange={(v) => onChange({ cardWidthMm: v })} />
            <NumberField label="Card height (mm)" value={settings.cardHeightMm} min={20} max={200} onChange={(v) => onChange({ cardHeightMm: v })} />
          </>
        )}

        <NumberField label="Gap between cards (mm)" value={settings.gapMm} min={0} max={30} onChange={(v) => onChange({ gapMm: Math.max(0, v) })} />
        <NumberField label="Min. page margin (mm)" value={settings.marginMm} min={0} max={40} onChange={(v) => onChange({ marginMm: Math.max(0, v) })} />

        {settings.mode !== 'single' && (
          <>
            <NumberField label="Back side shift → (mm)" value={settings.backOffsetXMm} min={-10} max={10} onChange={(v) => onChange({ backOffsetXMm: v })} />
            <NumberField label="Back side shift ↓ (mm)" value={settings.backOffsetYMm} min={-10} max={10} onChange={(v) => onChange({ backOffsetYMm: v })} />
          </>
        )}

        <label className="check">
          <input type="checkbox" checked={settings.cutOutline} onChange={(e) => onChange({ cutOutline: e.target.checked })} />
          Thin cutting outline (PDF / print)
        </label>
        <label className="check">
          <input type="checkbox" checked={settings.reviewAfterUpload} onChange={(e) => onChange({ reviewAfterUpload: e.target.checked })} />
          Open crop editor after each upload
        </label>
      </div>
      <p className="muted small">
        Fits {grid.rows} × {grid.cols} cards per page = <strong>{grid.perSheet} card{grid.perSheet === 1 ? '' : 's'} per sheet</strong>.
        {settings.mode !== 'single' && ' If the back side comes out slightly misaligned, measure the offset and enter it in "Back side shift".'}
        {' '}
        <button type="button" className="link-btn" onClick={onReset}>Reset settings</button>
      </p>
    </details>
  );
}
