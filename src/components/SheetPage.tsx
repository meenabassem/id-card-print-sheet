import type { Cell } from '../lib/layout';
import type { Card } from '../lib/types';

interface Props {
  cells: Cell[];
  cards: Map<string, Card>;
  paper: { width: number; height: number };
  outline: boolean;
  /** Screen preview shows placeholders for missing images; print leaves them blank. */
  variant: 'preview' | 'print';
}

const pct = (v: number, total: number) => `${(v / total) * 100}%`;

/** One printed side of a sheet. Positions are percentages of the paper, so it scales to any size. */
export function SheetPage({ cells, cards, paper, outline, variant }: Props) {
  return (
    <div className={`sheet-page ${variant}`} style={{ aspectRatio: `${paper.width} / ${paper.height}` }}>
      {cells.map((cell, i) => {
        const card = cards.get(cell.cardId);
        const face = card?.[cell.side];
        const style = {
          left: pct(cell.x, paper.width),
          top: pct(cell.y, paper.height),
          width: pct(cell.width, paper.width),
          height: pct(cell.height, paper.height),
        };
        return (
          <div key={i} className={`sheet-cell${outline ? ' outline' : ''}${face ? '' : ' missing'}`} style={style}>
            {face && <img src={face.url} alt="" />}
            {!face && variant === 'preview' && (
              <span>
                {card?.label}
                <br />
                {cell.side} missing
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}
