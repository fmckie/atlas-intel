// ============================================================================
// Atlas Intel — One betting question, drawn large
// The line is the chance people with money at stake give it. A beam marks each
// sudden move, as tall as the move was, and opens the headlines from that hour.
// ============================================================================

import { around, closest, jumps, type Jump, type Line, type News } from '@/services/jumps';
import { h, replaceChildren } from '@/utils/dom-utils';
import { sanitizeURL } from '@/utils/sanitize';

interface Graph { ask: string; question: string; line: Line; headlines: News[]; began: number | null; traded: number; ends: number; settled: { at: number; yes: boolean } | null; disputed: boolean; url: string; by: string; source: string; error?: string }
const HOUR = 3600, DAY = 86400, LEFT = 54, RIGHT = 86, TOP = 40, FOOT = 46;
const fmt = (t: number, o: Intl.DateTimeFormatOptions) => new Date(t * 1000).toLocaleString('en-GB', { ...o, timeZone: 'UTC' });
const stamp = (t: number) => fmt(t, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const hour = (t: number) => fmt(t, { hour: '2-digit', minute: '2-digit' });
const sec = (iso: string) => new Date(iso).getTime() / 1000;
const SPANS: [number, string][] = [[1, '24 hours'], [3, '3 days'], [7, '7 days'], [30, '30 days'], [0, 'All']];
const n1 = (v: number) => v.toFixed(1);

export class OddsGraph {
  readonly el = h('section', { class: 'odds-graph' });
  private reading = h('p', { class: 'reading', role: 'status' });
  private plot = h('div', { class: 'big-plot', tabindex: '0', role: 'slider', 'aria-label': 'Time. Use the arrow keys to move along the line', 'aria-valuemin': '0', 'aria-valuemax': '100' });
  private pinned = h('div', { class: 'pinned' });
  private foot = h('p', { class: 'small' });
  private spans = h('div', { class: 'spans' });
  private data: Graph | null = null;
  onLoad: (now: number) => void = () => undefined;
  private asked = '';
  private days = 7;
  private mine: number | null = null;
  private found: Jump[] = [];
  private picked = -1;
  private at: number | null = null;
  private from = 0;
  private to = 1;

  constructor() {
    this.el.append(h('div', { class: 'above' }, this.reading, this.spans), this.plot, this.pinned, this.foot);
    const point = (e: PointerEvent) => { const b = this.plot.getBoundingClientRect(); this.move(this.from + ((e.clientX - b.left - LEFT) / (b.width - LEFT - RIGHT)) * (this.to - this.from)); };
    this.plot.addEventListener('pointermove', point);
    this.plot.addEventListener('pointerdown', (e) => {
      point(e);
      const b = this.plot.getBoundingClientRect(), x = e.clientX - b.left, near = this.found.map((j, i) => [Math.abs(this.x(j.to) - x), i]).sort((p, q) => p[0] - q[0])[0];
      if (near && near[0] < 22) this.pick(near[1]);
    });
    this.plot.addEventListener('pointerleave', () => this.move(null));
    this.plot.addEventListener('blur', () => this.move(null));
    this.plot.addEventListener('keydown', (e) => {
      const way = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
      if (!way) return;
      e.preventDefault(); e.stopPropagation();
      this.move((this.at ?? this.to) + way * ((this.to - this.from) / 96));
    });
    new ResizeObserver(() => this.draw()).observe(this.plot);
  }

  /** Load a question. `mine` is your own percentage, drawn across the graph once you've given it. */
  async show(source: string, id: string, mine: number | null = null): Promise<boolean> {
    const key = `${source}:${id}`, same = key === this.asked && !!this.data;
    this.asked = key;
    this.mine = mine;
    if (!same) { this.data = null; replaceChildren(this.reading, h('span', null, 'Getting the past odds…')); replaceChildren(this.plot); replaceChildren(this.pinned); replaceChildren(this.foot); replaceChildren(this.spans); }
    const d = await fetch(`/api/intel/odds/${source}/${id}`).then(async (r) => (await r.json()) as Graph).catch(() => null);
    if (key !== this.asked) return false;
    if (!d || d.error || !d.line?.length) { if (!same) replaceChildren(this.reading, h('span', null, 'The betting site didn’t answer. Try again in a minute.')); return false; }
    this.data = d;
    this.onLoad(d.line[d.line.length - 1][1]);
    if (!same) { const old = (Date.now() / 1000 - d.line[0][0]) / DAY; this.days = old < 6.5 ? 0 : 7; }
    this.span(this.days);
    return true;
  }

  private span(days: number): void {
    const d = this.data!, now = Date.now() / 1000;
    this.days = days;
    this.to = d.settled ? Math.min(now, d.settled.at + HOUR) : now;
    this.from = Math.max(d.line[0][0], days ? this.to - days * DAY : 0);
    replaceChildren(this.spans, ...SPANS.filter(([n]) => !n || this.to - d.line[0][0] > (n - 0.5) * DAY).map(([n, name]) => h('button', { 'aria-pressed': String(n === days), onClick: () => this.span(n) }, name)));
    this.found = jumps(d.line, this.from, this.to, (this.to - this.from) / 16);
    const sizes = this.found.map((j) => Math.abs(j.after - j.before));
    this.picked = sizes.length ? sizes.indexOf(Math.max(...sizes)) : -1;
    this.at = null;
    this.draw();
    this.list();
    this.read();
    replaceChildren(this.foot, `${d.by}, $${d.traded.toLocaleString('en-GB')} ${d.source === 'kalshi' ? 'in contracts' : 'traded'}. ${d.traded < 50_000 ? 'That’s not much, so a few people can move it. ' : ''}${d.disputed ? 'The result is being argued over. ' : ''}All times are UTC. `, h('a', { href: sanitizeURL(d.url), target: '_blank', rel: 'noopener noreferrer' }, `See it on ${d.by}`));
  }

  private x(t: number): number { return LEFT + ((t - this.from) / (this.to - this.from)) * (this.plot.clientWidth - LEFT - RIGHT); }
  private y(v: number): number { return TOP + (1 - v / 100) * (this.plot.clientHeight - TOP - FOOT); }
  private value(t: number): number | null { let v: number | null = null; for (const [s, p] of this.data!.line) { if (s > t) break; v = p; } return v; }

  private draw(): void {
    const d = this.data, w = this.plot.clientWidth, tall = this.plot.clientHeight;
    if (!d || w < 200 || tall < 120) return;
    const end = w - RIGHT, out: string[] = [], base = tall - FOOT, seen = d.line.filter(([t]) => t >= this.from && t <= this.to), first = this.value(this.from);
    const line: Line = [...(first !== null && seen[0]?.[0] !== this.from ? [[this.from, first] as [number, number]] : []), ...seen];
    out.push('<defs><linearGradient id="under" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#5fd4ff" stop-opacity="0.26"/><stop offset="1" stop-color="#5fd4ff" stop-opacity="0"/></linearGradient></defs>');
    for (const v of [0, 25, 50, 75, 100]) out.push(`<path class="grid${v === 50 ? ' half' : ''}" d="M${LEFT} ${n1(this.y(v))}H${end}"/><text class="tick" x="${LEFT - 8}" y="${n1(this.y(v) + 4)}">${v}%</text>`);
    // Dates, or hours on a short stretch
    const long = this.to - this.from, fits = Math.max(2, Math.floor((end - LEFT) / 62)), step = [HOUR, 2 * HOUR, 4 * HOUR, 6 * HOUR, 12 * HOUR, DAY, 2 * DAY].find((s) => long / s <= fits) ?? Math.ceil(long / DAY / fits) * DAY;
    for (let t = Math.ceil(this.from / step) * step; t < this.to; t += step) if (this.x(t) < end - 30) out.push(`<path class="grid down" d="M${n1(this.x(t))} ${TOP}V${base}"/><text class="when" x="${n1(this.x(t))}" y="${tall - 8}">${step < DAY && new Date(t * 1000).getUTCHours() ? hour(t) : fmt(t, { day: 'numeric', month: 'short' })}</text>`);
    // Every headline is a tick along the bottom, and stripes show when Atlas wasn't saving them
    let blind = '';
    if (d.began && d.began > this.from) { const x = this.x(Math.min(d.began, this.to)); out.push(`<rect class="blind" x="${LEFT}" y="${base + 5}" width="${n1(Math.max(0, x - LEFT))}" height="12"/>`); blind = x - LEFT > 150 ? `<rect class="plate" x="${LEFT}" y="${base + 4}" width="132" height="14"/><text class="blind-name" x="${LEFT + 4}" y="${base + 15}">Some headlines missing</text>` : ''; }
    for (const n of d.headlines) { const t = sec(n.published); if (t > this.from && t < this.to) out.push(`<path class="news-tick" d="M${n1(this.x(t))} ${base + 5}v12"/>`); }
    out.push(blind);
    // The line
    const path = line.map(([t, v], i) => `${i ? 'L' : 'M'}${n1(this.x(t))} ${n1(this.y(v))}`).join('');
    if (line.length > 1) out.push(`<path class="under" d="${path}L${n1(this.x(line[line.length - 1][0]))} ${base}L${n1(this.x(line[0][0]))} ${base}Z"/><path class="odds-line" d="${path}"/>`);
    // Jumps
    this.found.forEach((j, i) => {
      const x = this.x(j.to), a = this.y(j.before), b = this.y(j.after), up = j.after > j.before;
      out.push(`<g class="jump ${up ? 'up' : 'down'}${i === this.picked ? ' on' : ''}"><path class="stem" d="M${n1(x)} 26V${n1(Math.min(a, b))}"/><path class="beam" d="M${n1(x)} ${n1(a)}V${n1(b)}"/><circle class="pin" cx="${n1(x)}" cy="16" r="11"/><text class="pin-no" x="${n1(x)}" y="20">${i + 1}</text></g>`);
    });
    // Where it stands, and your own number
    const last = line[line.length - 1], now = this.y(last[1]);
    if (this.mine !== null) {
      const mine = this.y(this.mine), off = mine - now, close = Math.abs(off) < 26, shift = close ? (off <= 0 ? -26 : 26) - off : 0;
      out.push(`<path class="mine" d="M${LEFT} ${n1(mine)}H${end}"/><text class="mine-name" x="${end + 8}" y="${n1(mine + 5 + shift)}">You ${this.mine}%</text>`);
      if (!close) out.push(`<path class="apart" d="M${end + 2} ${n1(mine)}V${n1(now)}"/>`);
    }
    out.push(`<circle class="here" cx="${n1(this.x(last[0]))}" cy="${n1(now)}" r="4.5"/><text class="here-name" x="${end + 8}" y="${n1(now + 6)}">${d.settled ? (d.settled.yes ? 'Yes' : 'No') : `${Math.round(last[1])}%`}</text>`);
    out.push('<g class="cross" visibility="hidden"><path/><circle r="4.5"/></g>');
    this.plot.innerHTML = `<svg width="${w}" height="${tall}" viewBox="0 0 ${w} ${tall}" aria-hidden="true">${out.join('')}</svg>`;
    this.cross();
  }

  private move(t: number | null): void {
    this.at = t === null || !this.data ? null : Math.min(Math.max(t, this.from), this.to);
    this.cross();
    this.read();
  }

  private cross(): void {
    const g = this.plot.querySelector<SVGGElement>('.cross'), v = this.at === null ? null : this.value(this.at);
    if (!g) return;
    g.setAttribute('visibility', v === null ? 'hidden' : 'visible');
    if (v === null) return;
    const x = n1(this.x(this.at!));
    g.querySelector('path')!.setAttribute('d', `M${x} ${TOP}V${this.plot.clientHeight - FOOT}`);
    g.querySelector('circle')!.setAttribute('cx', x);
    g.querySelector('circle')!.setAttribute('cy', n1(this.y(v)));
  }

  private read(): void {
    const d = this.data;
    if (!d) return;
    const last = d.line[d.line.length - 1], t = this.at ?? last[0], v = this.value(t) ?? last[1], then = this.value(this.from) ?? d.line[0][1], move = Math.round(v - then);
    this.plot.setAttribute('aria-valuenow', String(Math.round(v)));
    this.plot.setAttribute('aria-valuetext', `${stamp(t)}: ${Math.round(v)}%`);
    replaceChildren(this.reading, ...[h('b', null, `${Math.round(v)}%`), h('span', null, this.at === null ? (d.settled ? `settled ${d.settled.yes ? 'yes' : 'no'}` : 'chance now') : stamp(t)), this.at === null && Math.abs(move) >= 1 ? h('span', { class: move > 0 ? 'up' : 'down' }, `${move > 0 ? 'up' : 'down'} ${Math.abs(move)} ${Math.abs(move) === 1 ? 'point' : 'points'} since ${fmt(this.from, { day: 'numeric', month: 'short' })}`) : null].filter((x): x is HTMLElement => !!x));
  }

  private every = false;
  private pick(i: number): void { this.picked = i; this.every = false; this.draw(); this.list(); }

  /** What was being reported around the chosen jump. */
  private list(): void {
    const d = this.data!, j = this.found[this.picked];
    if (!j) return replaceChildren(this.pinned, h('p', { class: 'small' }, 'The odds haven’t jumped in this stretch. A jump is 8 points or more within two hours.'));
    const all = around(d.headlines, j), near = this.every ? all : closest(all, j, 4), size = Math.round(Math.abs(j.after - j.before)), blind = d.began !== null && d.began > j.to + HOUR;
    replaceChildren(this.pinned,
      h('div', { class: 'jump-list', role: 'group', 'aria-label': 'Sudden moves' }, ...this.found.map((k, i) => h('button', { class: k.after > k.before ? 'up' : 'down', 'aria-pressed': String(i === this.picked), onClick: () => this.pick(i) }, h('i', null, String(i + 1)), `${k.after > k.before ? '+' : '−'}${Math.round(Math.abs(k.after - k.before))}`))),
      h('div', { class: 'jump-says' },
        h('p', null, h('b', null, `${j.after > j.before ? 'Up' : 'Down'} ${size} points, to ${Math.round(j.after)}%`), ` by ${hour(j.to)} on ${fmt(j.to, { day: 'numeric', month: 'long' })}`),
        all.length ? h('ul', null, ...near.map((n) => h('li', null, h('small', null, `${hour(sec(n.published))} ${n.outlet}`), h('a', { href: sanitizeURL(n.url), target: '_blank', rel: 'noopener noreferrer' }, n.title)))) : null,
        h('p', { class: 'small' }, all.length ? `${near.length < all.length ? 'The closest in time' : 'Published around then'}. That doesn’t mean they caused it. ` : blind ? 'Atlas wasn’t saving headlines yet, so it can’t show what was being reported.' : 'None of the outlets Atlas reads had a headline on this around then.', near.length < all.length ? h('button', { class: 'go', onClick: () => { this.every = true; this.list(); } }, `Show all ${all.length}`) : null)));
  }
}
