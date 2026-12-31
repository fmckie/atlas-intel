// ============================================================================
// Atlas Intel — The dial used on every page
// Straight up is normal. Left is lower or down, right is higher or up. The pale
// band is the normal range, and each end is the furthest it has been.
// ============================================================================

import { h } from '@/utils/dom-utils';

export type Tone = 'up' | 'down' | 'odd' | 'plain';
const R = 41, SWEEP = 132;
const clamp = (v: number) => Math.max(-1, Math.min(1, v));
const at = (v: number, r: number) => { const a = ((v * SWEEP - 90) * Math.PI) / 180; return `${(50 + Math.cos(a) * r).toFixed(2)} ${(50 + Math.sin(a) * r).toFixed(2)}`; };
const arc = (from: number, to: number, r = R) => `M${at(from, r)}A${r} ${r} 0 ${Math.abs(to - from) * SWEEP > 180 ? 1 : 0} ${to > from ? 1 : 0} ${at(to, r)}`;

/** `value` and `band` are shares of the way to the end of the dial, from -1 to 1 and 0 to 1. */
export function dial(value: number, band: number, tone: Tone, text: string): HTMLElement {
  const v = clamp(value), el = h('span', { class: `dial-face ${tone}` });
  const ticks = [-1, -0.5, 0, 0.5, 1].map((t) => `<path class="tick" d="M${at(t, 46)}L${at(t, t ? 48.5 : 50)}"/>`).join('');
  el.innerHTML = `<svg viewBox="0 0 100 100" aria-hidden="true"><path class="track" d="${arc(-1, 1)}"/><path class="band" d="${arc(-clamp(band), clamp(band))}"/>${ticks}${Math.abs(v) > 0.004 ? `<path class="value" pathLength="1" d="${arc(0, v)}"/>` : ''}<path class="hand" d="M${at(v, 34)}L${at(v, 47)}"/></svg>`;
  el.append(h('b', null, text));
  return el;
}

/** How a week compares with the weeks before it: the middle one, and the biggest. */
export function weeks(history: number[], week: number): { usual: number; most: number } {
  const moves = history.slice(5, -5).map((v, i) => Math.abs(v / history[i] - 1) * 100).sort((a, b) => a - b);
  return moves.length < 10 ? { usual: 0, most: Math.max(Math.abs(week), 1) } : { usual: moves[Math.floor(moves.length / 2)], most: Math.max(moves[moves.length - 1], Math.abs(week)) };
}
