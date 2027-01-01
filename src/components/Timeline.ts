// ============================================================================
// Atlas Intel — Timeline: odds, oil, ships, attacks and headlines on one clock
// Move across it, or use the arrow keys, to read every source at the same hour.
// Gaps stay gaps: where a market was shut or Atlas has no data, nothing is drawn.
// ============================================================================

import { valueAt, type Bet, type Line, type Situation } from '@/services/since';
import { h, replaceChildren } from '@/utils/dom-utils';

const DAY = 86400, HOUR = 3600, RIGHT = 54;
const LANES = { odds: [26, 132], oil: [194, 84], ships: [314, 62], attacks: [412, 18], news: [466, 34] } as const; // top, height
const HEIGHT = 524;
const sec = (iso: string) => new Date(iso).getTime() / 1000;
const stamp = (t: number) => new Date(t * 1000).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' });
const esc = (t: string) => t.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

export class Timeline {
  readonly el = h('div', { class: 'timeline' });
  private svg = h('div', { class: 'plot', tabindex: '0', role: 'slider', 'aria-label': 'Time. Use the arrow keys to move an hour at a time', 'aria-valuemin': '0', 'aria-valuemax': '100' });
  private read = h('dl', { class: 'at-once' });
  private data: Situation | null = null;
  private days = 7;
  private base = 0;
  private at: number | null = null;
  private from = 0;
  private to = 1;

  constructor() {
    const pick = (days: number, label: string) => h('button', { 'aria-pressed': String(days === this.days), onClick: (e: Event) => { this.days = days; this.at = null; (e.currentTarget as HTMLElement).parentElement!.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b === e.currentTarget))); this.draw(); } }, label);
    this.el.append(h('div', { class: 'spans' }, pick(3, '3 days'), pick(7, '7 days'), pick(30, '30 days')), this.read, this.svg);
    this.svg.addEventListener('pointermove', (e) => { const b = this.svg.getBoundingClientRect(); this.move(this.from + ((e.clientX - b.left) / (b.width - RIGHT)) * (this.to - this.from)); });
    this.svg.addEventListener('pointerleave', () => this.move(null));
    this.svg.addEventListener('keydown', (e) => {
      const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
      if (!step) return;
      e.preventDefault();
      this.move((this.at ?? this.to) + step * HOUR * (e.shiftKey ? 24 : 1));
    });
    this.svg.addEventListener('blur', () => this.move(null));
    new ResizeObserver(() => this.draw()).observe(this.svg);
  }

  set(data: Situation, base: number): void { this.data = data; this.base = base; this.draw(); }

  private x(t: number): number { return ((t - this.from) / (this.to - this.from)) * (this.svg.clientWidth - RIGHT); }

  private path(line: Line, y: (v: number) => number, gap: number): string {
    let d = '', last = -Infinity;
    for (const [t, v] of line) {
      if (t < this.from) continue;
      d += `${t - last > gap ? 'M' : 'L'}${this.x(t).toFixed(1)} ${y(v).toFixed(1)}`;
      last = t;
    }
    return d;
  }

  private draw(): void {
    const d = this.data, wide = this.svg.clientWidth;
    if (!d || wide < 200) return;
    this.to = Date.now() / 1000;
    this.from = this.to - this.days * DAY;
    const end = wide - RIGHT, out: string[] = [];
    const title = (y: number, text: string) => out.push(`<text class="lane" x="0" y="${y - 9}">${text}</text>`);
    const inside = (t: number) => t >= this.from && t <= this.to;

    // Days
    const every = this.days > 10 ? 5 : 1;
    for (let t = Math.ceil(this.from / DAY) * DAY, i = 0; t < this.to; t += DAY, i++) {
      out.push(`<path class="day" d="M${this.x(t).toFixed(1)} 20V${HEIGHT - 20}"/>`);
      if (i % every === 0 && this.x(t) < end - 24) out.push(`<text class="date" x="${(this.x(t) + 4).toFixed(1)}" y="${HEIGHT - 5}">${new Date(t * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })}</text>`);
    }

    // Odds
    const [top, tall] = LANES.odds, odds = (v: number) => top + tall - (v / 100) * tall, lines = d.bets.filter((b) => b.theme === 'us_iran' || b.theme === 'israel_iran');
    title(top, 'Odds of a ceasefire holding between Iran and <tspan class="us_iran">the US</tspan> or <tspan class="israel_iran">Israel</tspan>');
    for (const v of [0, 50, 100]) out.push(`<path class="grid" d="M0 ${odds(v)}H${end}"/><text class="tick" x="${end + 6}" y="${odds(v) + 4}">${v}%</text>`);
    for (const b of lines) out.push(`<path class="line ${b.theme}" d="${this.path(b.history, odds, 6 * HOUR)}"/>`);
    for (const b of lines) if (b.settled && inside(b.settled.at)) {
      const x = this.x(b.settled.at), late = x > end - 110;
      out.push(`<path class="ruled" d="M${x - 5} ${odds(0) - 5}l10 10m0 -10l-10 10"/><text class="mark" x="${late ? x - 9 : x + 9}" y="${odds(0) - 7}" ${late ? 'text-anchor="end"' : ''}>US bet settled ${b.settled.yes ? 'yes' : 'no'}</text>`);
    }

    // Oil
    const [oTop, oTall] = LANES.oil, seen = d.oil.filter(([t]) => t >= this.from);
    title(oTop, 'Brent oil, $ a barrel');
    if (seen.length > 1) {
      const lo = Math.min(...seen.map((p) => p[1])), hi = Math.max(...seen.map((p) => p[1])), y = (v: number) => oTop + oTall - ((v - lo) / (hi - lo || 1)) * oTall, shut = seen[seen.length - 1][0];
      for (const v of [lo, hi]) out.push(`<path class="grid" d="M0 ${y(v)}H${end}"/><text class="tick" x="${end + 6}" y="${y(v) + 4}">${v.toFixed(0)}</text>`);
      out.push(`<path class="line oil" d="${this.path(d.oil, y, 4 * HOUR)}"/>`);
      if (this.to - shut > 4 * HOUR && end - this.x(shut) > 64) out.push(`<text class="mark" x="${this.x(shut) + 8}" y="${oTop + oTall / 2 + 4}">Not trading</text>`);
    }

    // Ships
    const [sTop, sTall] = LANES.ships, most = Math.max(...d.crossings.map((c) => c[1]), 1), one = Math.max(2, this.x(this.from + DAY) - 3);
    title(sTop, 'Goods ships through Hormuz a day, with tankers in bright');
    for (const [iso, all, tankers] of d.crossings) {
      const t = sec(iso);
      if (t + DAY <= this.from) continue;
      const x = Math.max(0, this.x(t) + 1), w = Math.max(1, Math.min(one, this.x(t) + one - x));
      for (const [v, kind] of [[all, 'all'], [tankers, 'tankers']] as const) { const tall_ = (v / most) * sTall; out.push(`<rect class="bar ${kind}" x="${x.toFixed(1)}" y="${(sTop + sTall - tall_).toFixed(1)}" width="${w.toFixed(1)}" height="${tall_.toFixed(1)}"/>`); }
    }
    out.push(`<path class="grid" d="M0 ${sTop + sTall}H${end}"/><text class="tick" x="${end + 6}" y="${sTop + 8}">${most}</text>`);

    // Attacks
    const [aTop, aTall] = LANES.attacks;
    title(aTop, 'Attacks on ships');
    out.push(`<path class="grid" d="M0 ${aTop + aTall / 2}H${end}"/>`);
    for (const a of d.attacks) if (inside(a.at)) out.push(`<path class="attack" d="M${this.x(a.at).toFixed(1)} ${aTop + 1}l7 8l-7 8l-7 -8z"><title>${esc(`${stamp(a.at)} UTC. ${a.ship}, ${a.place}`)}</title></path>`);

    // Headlines, in blocks of six hours
    const [nTop, nTall] = LANES.news, blocks = new Map<number, number>(), size = 6 * HOUR;
    for (const n of d.headlines) { const k = Math.floor(sec(n.published) / size) * size; if (k >= this.from) blocks.set(k, (blocks.get(k) ?? 0) + 1); }
    const busy = Math.max(...blocks.values(), 1), first = Math.min(...d.headlines.map((n) => sec(n.published)));
    title(nTop, 'Headlines naming Iran or Hormuz, every six hours');
    for (const [k, n] of blocks) { const tall_ = (n / busy) * nTall; out.push(`<rect class="bar news" x="${(this.x(k) + 1).toFixed(1)}" y="${(nTop + nTall - tall_).toFixed(1)}" width="${Math.max(1, Math.min(this.x(k + size), end) - this.x(k) - 2).toFixed(1)}" height="${tall_.toFixed(1)}"/>`); }
    out.push(`<path class="grid" d="M0 ${nTop + nTall}H${end}"/>`);
    if (d.headlines.length && first > this.from + DAY) out.push(`<text class="mark" x="${(this.x(first) - 8).toFixed(1)}" y="${nTop + nTall - 8}" text-anchor="end">No headlines saved before this</text>`);

    if (inside(this.base)) { const x = this.x(this.base), late = x > end - 120; out.push(`<path class="base" d="M${x} 16V${HEIGHT - 20}"/><text class="mark base-name" x="${late ? x - 6 : x + 6}" y="11" ${late ? 'text-anchor="end"' : ''}>Compared from here</text>`); }
    out.push('<path class="now" d="M-9 0"/>');
    this.svg.innerHTML = `<svg width="${wide}" height="${HEIGHT}" aria-hidden="true">${out.join('')}</svg>`;
    this.move(this.at);
  }

  /** Read every source at one moment. With no moment picked, show the latest. */
  private move(t: number | null): void {
    const d = this.data;
    if (!d) return;
    this.at = t === null ? null : Math.max(this.from, Math.min(this.to, t));
    const now = this.at ?? this.to, x = this.x(now);
    this.svg.querySelector('.now')?.setAttribute('d', this.at === null ? 'M-9 0' : `M${x} 16V${HEIGHT - 20}`);
    const odds = (theme: string): string => {
      const all = d.bets.filter((b) => b.theme === theme), live = (b: Bet) => valueAt(b.history, now) !== null && !(b.settled && b.settled.at <= now);
      const b = all.find((v) => live(v) && v.settled) ?? all.find(live), v = b && valueAt(b.history, now);
      return b && v !== null && v !== undefined ? `${Math.round(v)}% to ${b.by}` : 'No open bet';
    };
    const oil = valueAt(d.oil, now), traded = d.oil.filter((p) => p[0] <= now).at(-1)?.[0] ?? 0, day = d.crossings.filter((c) => sec(c[0]) <= now).at(-1), near = this.at === null ? DAY : 12 * HOUR;
    const hit = d.attacks.filter((a) => (this.at === null ? a.at > now - near : Math.abs(a.at - now) < near)).length;
    const rows: [string, string][] = [[this.at === null ? 'Latest' : 'At', `${stamp(now)} UTC`], ['US and Iran', odds('us_iran')], ['Israel and Iran', odds('israel_iran')], ['Oil', oil === null ? 'Not known' : `$${oil.toFixed(2)}${now - traded > 4 * HOUR ? ', shut' : ''}`],
      ['Ships', day && now - sec(day[0]) < 2.5 * DAY ? `${day[1]} on ${new Date(day[0]).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}` : 'Not known'], ['Attacks', `${hit} ${this.at === null ? 'in 24 hours' : 'within 12 hours'}`]];
    replaceChildren(this.read, ...rows.map(([k, v]) => h('div', null, h('dt', null, k), h('dd', null, v))));
    this.svg.setAttribute('aria-valuenow', String(Math.round(((now - this.from) / (this.to - this.from)) * 100)));
    this.svg.setAttribute('aria-valuetext', rows.map(([k, v]) => `${k} ${v}`).join(', '));
  }
}
