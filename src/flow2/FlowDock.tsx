import { Fragment, useEffect, useRef, useState } from 'react';
import type * as Y from 'yjs';
import { IconGroup, IconHighlight, IconRedo, IconThread, IconUndo, IconUnlink } from '../ui/icons';
import { FLOW_HIGHLIGHTS, FLOW_MARKS, type FlowHighlight, type FlowMark } from './model';
import type { Dock } from './Flow2Editor';

// The toolbar along the bottom of the flow: undo and redo; mark an argument (extended, dropped, answered, key);
// highlight a cell in a color; link cells to an argument and unlink; extend or cross-apply; group. It acts on the
// sheet you are working in. Hovering a tool shows its name, what it does and its keys.
// The arrangement, a floating dock of icon buttons in groups, follows Flowist's toolbar (by Elli; used with permission).

const MARK_GLYPH: Record<FlowMark, string> = { extended: '→', dropped: '!', answered: '✓', key: '★' };
const MARK_NAME: Record<FlowMark, string> = { extended: 'Extended', dropped: 'Dropped', answered: 'Answered', key: 'Key argument' };
const MARK_HELP: Record<FlowMark, string> = {
  extended: 'You carried this argument forward. Click again to clear.',
  dropped: 'The other side did not answer this. Click again to clear.',
  answered: 'This argument has been dealt with. Click again to clear.',
  key: 'An argument that matters most. Click again to clear.',
};
/** The letter pressed with Ctrl/Cmd+Shift for each mark (SheetView.tsx handles the keys). */
export const MARK_KEY: Record<FlowMark, string> = { extended: 'U', dropped: 'D', answered: 'A', key: 'K' };
const HL_NAME: Record<FlowHighlight, string> = { yellow: 'Yellow', green: 'Green', blue: 'Blue', pink: 'Pink', orange: 'Orange' };

export function FlowDock({ dock, undo }: { dock: Dock | null; undo: Y.UndoManager }) {
  const f = dock?.flags;
  const a = dock?.api;
  const [colors, setColors] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!colors) return;
    const away = (e: PointerEvent) => {
      if (!(e.target as HTMLElement).closest('.f2-dock-colors, .f2-dock-hl')) setColors(false);
    };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [colors]);
  const keep = (e: React.MouseEvent) => e.preventDefault(); // keep the caret in the cell
  const mac = typeof navigator !== 'undefined' && navigator.platform.includes('Mac');
  const combo = (...keys: string[]) => [mac ? '⌘' : 'Ctrl', ...keys].join(mac ? '' : '+').replace('Shift', mac ? '⇧' : 'Shift');
  const btn = (label: string, help: string, keys: string | null, on: boolean | undefined, enabled: boolean, click: () => void, children: React.ReactNode, extra = '') => (
    <span className="f2-dock-item">
      <button type="button" className={'f2-dock-btn' + (on ? ' is-on' : '') + extra} aria-label={label} aria-keyshortcuts={keys ?? undefined} aria-pressed={on === undefined ? undefined : on} aria-disabled={!enabled} onMouseDown={keep} onClick={() => enabled && click()}>
        {children}
      </button>
      <span className="f2-dock-tip" role="tooltip">
        <span className="f2-dock-tip-name">
          {label}
          {keys && <kbd>{keys}</kbd>}
        </span>
        <span className="f2-dock-tip-help">{help}</span>
      </span>
    </span>
  );
  return (
    <div className="f2-dock" role="toolbar" aria-label="Flow tools" ref={wrap} onMouseDown={(e) => e.stopPropagation()}>
      {btn('Undo', 'Take back the last change.', combo('Z'), undefined, true, () => undo.undo(), <IconUndo />)}
      {btn('Redo', 'Put back what Undo took away.', combo('Shift', 'Z'), undefined, true, () => undo.redo(), <IconRedo />)}
      <span className="f2-dock-sep" />
      {FLOW_MARKS.map((m) => (
        <Fragment key={m}>{btn(MARK_NAME[m], MARK_HELP[m], combo('Shift', MARK_KEY[m]), f?.mark === m, !!f?.canMark, () => a?.mark(m), <span className="f2-dock-glyph">{MARK_GLYPH[m]}</span>, ` mark-${m}`)}</Fragment>
      ))}
      <span className="f2-dock-item">
        <button type="button" className={'f2-dock-btn f2-dock-hl' + (f?.highlight ? ` is-on hl-${f.highlight}` : '')} aria-label="Highlight" aria-haspopup="true" aria-expanded={colors} aria-disabled={!f?.canMark} onMouseDown={keep} onClick={() => f?.canMark && setColors((o) => !o)}>
          <IconHighlight />
        </button>
        {!colors && (
          <span className="f2-dock-tip" role="tooltip">
            <span className="f2-dock-tip-name">
              Highlight<kbd>{combo('Shift', 'H')}</kbd>
            </span>
            <span className="f2-dock-tip-help">Color the cell, like a highlighter. The keys step through the colors.</span>
          </span>
        )}
        {colors && (
          <span className="f2-dock-colors" role="group" aria-label="Highlight color">
            {FLOW_HIGHLIGHTS.map((h) => (
              <button key={h} type="button" className={`f2-swatch hl-${h}` + (f?.highlight === h ? ' is-on' : '')} aria-label={HL_NAME[h]} aria-pressed={f?.highlight === h} title={HL_NAME[h]} onMouseDown={keep} onClick={() => (a?.highlight(f?.highlight === h ? null : h), setColors(false))} />
            ))}
            <button type="button" className="f2-swatch is-none" aria-label="No highlight" title="No highlight" onMouseDown={keep} onClick={() => (a?.highlight(null), setColors(false))}>
              ×
            </button>
          </span>
        )}
      </span>
      <span className="f2-dock-sep" />
      {btn(f?.linking ? 'Cancel link' : 'Link', 'Draw a line from the selected cells to the argument they answer: press it, then click the argument in the speech before.', combo('Shift', 'L'), !!f?.linking, !!f?.canLink || !!f?.linking, () => a?.link(), <IconThread />)}
      {btn('Unlink', 'Remove the line from this cell to the argument. The cell stays where it is.', null, undefined, !!f?.canUnlink && !f?.linking, () => a?.unlink(), <IconUnlink />)}
      <span className="f2-dock-sep" />
      {btn('Extend', 'Point this cell at an earlier argument on this sheet.', combo('Shift', 'E'), undefined, !!f?.canRef, () => a?.ref('e'), <span className="f2-dock-glyph">↺</span>)}
      {btn('Cross-apply', 'Apply an argument from another sheet here.', combo('Shift', 'X'), undefined, !!f?.canRef, () => a?.ref('x'), <span className="f2-dock-glyph">↗</span>)}
      <span className="f2-dock-sep" />
      {btn('Group', 'Draw the selected cells as one framed block.', combo('G'), undefined, !!f?.canGroup, () => a?.group(), <IconGroup />)}
      {f?.canUngroup && !f.canGroup && btn('Ungroup', 'Take this cell out of its group.', combo('Shift', 'G'), undefined, true, () => a?.ungroup(), <span className="f2-dock-glyph">⊟</span>)}
      {f?.linking && <span className="f2-dock-hint">Click the argument these answer. Esc cancels.</span>}
    </div>
  );
}
