// ============================================================================
// Atlas Intel — Economy: a wall of dials, and one of them explained
// Every reading is compared with its own last ten years. Built by feeds/economy.py.
// ============================================================================

import { dial } from '@/components/dial';
import { dataBridge } from '@/services/data-bridge';
import { h, replaceChildren, timeAgo } from '@/utils/dom-utils';

interface Factor { group: string; name: string; before: string; after: string; digits: number; usual: string; date: string; value: number; year_ago: number; above: number; below: number; since: number; history: number[] }
interface Link { name: string; size: number; points: boolean; effect: number; strength: string }
interface Sector { name: string; per_market_1: number; found: Link[] }
interface Economy { factors: { fetched: string; rows: Factor[] }; sectors?: { rows: Sector[] } }

const number = (f: Factor, v: number) => `${v < 0 && Number(Math.abs(v).toFixed(f.digits)) ? '−' : ''}${f.before}${Math.abs(v).toLocaleString('en-GB', { minimumFractionDigits: f.digits, maximumFractionDigits: f.digits })}${f.after}`;
/** Short enough to sit inside a dial. */
const brief = (f: Factor) => number(f, f.value).replace(' billion', 'bn').replace(' points', '');
const place = (f: Factor) => (f.above >= 100 ? `The highest since ${f.since}` : f.below >= 100 ? `The lowest since ${f.since}` : f.above >= f.below ? `Higher than ${f.above}% of readings since ${f.since}` : `Lower than ${f.below}% of readings since ${f.since}`);
const day = (iso: string) => new Date(`${iso}T12:00Z`).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' });
const rarity = (f: Factor) => Math.max(f.above, f.below), odd = (f: Factor) => rarity(f) >= 90;
const face = (f: Factor) => dial((f.above + (100 - f.below) - 100) / 100, 0.5, odd(f) ? 'odd' : 'plain', brief(f));

export class EconomyPanel {
  readonly el = h('section', { class: 'brief economy', 'aria-label': 'Economy' });
  private focus = h('div', { class: 'focus', 'aria-live': 'polite' });
  private picked: string | null = null;

  constructor(parent: HTMLElement) {
    parent.appendChild(this.el);
    dataBridge.on('economy', () => { if (this.isOpen) this.render(false); });
    window.addEventListener('keydown', (e) => { if (e.key === 'Escape') this.close(); });
  }

  get isOpen(): boolean { return this.el.classList.contains('open'); }
  close(): void { this.el.classList.remove('open'); }
  open(): void { this.el.classList.add('open'); this.render(true); this.el.scrollTop = 0; }

  private render(fresh: boolean): void {
    const d = dataBridge.getCached<Economy>('economy'), head = h('header', null, h('h2', null, 'Economy'), h('button', { class: 'close', 'aria-label': 'Close economy', onClick: () => this.close() }, '×'));
    this.el.classList.toggle('fresh', fresh);
    if (!d?.factors) return replaceChildren(this.el, head, h('p', { class: 'empty' }, 'The readings are loading. This takes about a minute the first time.'));
    const rows = d.factors.rows, first = rows.find((f) => f.name === this.picked) ?? [...rows].sort((a, b) => rarity(b) - rarity(a))[0], count = rows.filter(odd).length;
    const tile = (f: Factor) => h('button', { class: `tile${odd(f) ? ' odd' : ''}`, 'data-name': f.name, 'aria-pressed': String(f === first), title: place(f), onClick: () => this.pick(f) }, face(f), h('span', null, f.name));
    replaceChildren(this.el, head, this.focus,
      h('p', { class: 'dial-note' }, `Each dial compares a reading with its own last ten years. Straight up is typical and the pale band is the middle half. The ${count} in amber are unusually high or low.`),
      ...[...new Set(rows.map((f) => f.group))].map((g) => h('article', null, h('h3', null, g), h('div', { class: 'wall-of-dials' }, ...rows.filter((f) => f.group === g).map(tile)))),
      ...(d.sectors?.rows.length ? [this.sectors(d.sectors.rows)] : []),
      h('footer', null, `Checked ${timeAgo(new Date(d.factors.fetched).getTime())}. Sources: FRED (US Federal Reserve, European Central Bank, OECD, IMF, Eurostat, ICE BofA, University of Michigan), UK Office for National Statistics, New York Fed, NOAA, Economic Policy Uncertainty, and the Geopolitical Risk Index by Caldara and Iacoviello. The notes say what usually happens, not what will. Most readings are for the US, because it publishes the most free data.`));
    this.explain(first);
  }

  private pick(f: Factor): void {
    this.picked = f.name;
    this.el.querySelectorAll('.tile').forEach((t) => t.setAttribute('aria-pressed', String((t as HTMLElement).dataset.name === f.name)));
    this.explain(f);
    if (getComputedStyle(this.focus).position !== 'sticky') this.focus.scrollIntoView({ block: 'start' });
  }

  private explain(f: Factor): void {
    const lo = Math.min(...f.history), hi = Math.max(...f.history), at = (v: number, i: number) => `${((i / (f.history.length - 1)) * 100).toFixed(1)} ${(56 - ((v - lo) / (hi - lo || 1)) * 50).toFixed(1)}`;
    const line = f.history.map((v, i) => `${i ? 'L' : 'M'}${at(v, i)}`).join(''), chart = h('div', { class: 'history' });
    chart.innerHTML = `<svg viewBox="0 0 100 60" preserveAspectRatio="none" aria-hidden="true"><path class="area" d="${line}L100 60L0 60Z"/><path class="line" d="${line}"/></svg>`;
    replaceChildren(this.focus, h('div', { class: `reading${odd(f) ? ' odd' : ''}` }, h('h3', null, f.name), h('strong', null, number(f, f.value)), h('p', { class: 'where' }, `${place(f)}.`), h('p', null, f.usual)),
      h('div', null, chart, h('p', { class: 'ends' }, h('span', null, `Since ${f.since}`), h('span', null, `A year ago ${number(f, f.year_ago)}`), h('span', null, day(f.date)))));
  }

  private sectors(rows: Sector[]): HTMLElement {
    const text = (l: Link) => `${l.name} ${l.points ? `up ${l.size} points` : `up ${l.size}%`}: ${l.effect >= 0 ? 'up' : 'down'} ${Math.abs(l.effect).toFixed(1)}% (${l.strength} link)`;
    return h('article', null, h('h3', null, 'How parts of the US share market have moved with these'),
      h('p', { class: 'note' }, 'Averages over two years of weekly moves, on top of the whole market’s own move. A link in the past isn’t proof of a cause, and may not continue.'),
      h('div', { class: 'links' }, ...rows.map((s) => h('div', null, h('b', null, s.name), h('span', null, h('span', null, `When the whole market rose 1%: ${s.per_market_1 >= 0 ? 'up' : 'down'} ${Math.abs(s.per_market_1).toFixed(1)}%`), ...(s.found.length ? s.found.map((l) => h('span', null, `When ${text(l)}`)) : [h('small', null, 'No clear link with oil, gas, gold, copper, the dollar or US interest rates')]))))));
  }
}
