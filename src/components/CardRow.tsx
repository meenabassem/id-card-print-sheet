import type { Card, Side } from '../lib/types';
import { FaceSlot, PickButton } from './FaceSlot';

interface Props {
  card: Card;
  /** Effective number of copies (resolved for auto cards). */
  copies: number;
  aspect: number;
  busy: (side: Side) => string | undefined;
  canRemove: boolean;
  onFaceFile: (side: Side, file: File) => void;
  onBothSidesFile: (file: File) => void;
  onEdit: (side: Side) => void;
  onRemoveFace: (side: Side) => void;
  onChange: (patch: Partial<Pick<Card, 'label' | 'copies' | 'autoCopies'>>) => void;
  onSwap: () => void;
  onRemove: () => void;
}

export function CardRow(props: Props) {
  const { card, copies, aspect, busy } = props;
  const setCopies = (n: number) => props.onChange({ copies: Math.max(1, Math.min(99, n)), autoCopies: false });
  return (
    <section className="card-row">
      <div className="card-row-header">
        <input
          className="card-label"
          value={card.label}
          onChange={(e) => props.onChange({ label: e.target.value })}
          aria-label="Card name"
        />
        <div className="copies">
          <span className="muted">Copies</span>
          <button type="button" onClick={() => setCopies(copies - 1)} aria-label="Fewer copies">−</button>
          <input
            type="number"
            min={1}
            max={99}
            value={copies}
            onChange={(e) => setCopies(Number(e.target.value) || 1)}
            aria-label="Copies"
          />
          <button type="button" onClick={() => setCopies(copies + 1)} aria-label="More copies">+</button>
          <label className="check small" title="Automatically use as many copies as needed to fill the sheet">
            <input type="checkbox" checked={card.autoCopies} onChange={(e) => props.onChange({ autoCopies: e.target.checked })} />
            Fill sheet
          </label>
        </div>
      </div>

      <div className="faces">
        {(['front', 'back'] as const).map((side) => (
          <FaceSlot
            key={side}
            label={side === 'front' ? 'Front' : 'Back'}
            face={card[side]}
            busy={busy(side)}
            aspect={aspect}
            onFile={(file) => props.onFaceFile(side, file)}
            onEdit={() => props.onEdit(side)}
            onRemove={() => props.onRemoveFace(side)}
          />
        ))}
      </div>

      <div className="card-row-footer">
        <PickButton onFile={props.onBothSidesFile} className="small-btn" title="One scan/photo that contains both the front and the back">
          📄 Both sides in one scan
        </PickButton>
        <button type="button" className="small-btn" onClick={props.onSwap} disabled={!card.front && !card.back}>⇄ Swap front/back</button>
        {props.canRemove && (
          <button type="button" className="small-btn danger" onClick={props.onRemove}>Remove card</button>
        )}
      </div>
    </section>
  );
}
