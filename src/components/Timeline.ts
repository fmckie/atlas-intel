// ============================================================================
// Atlas Intel — Timeline: odds, oil, ships, attacks and headlines on one clock
// Each row says what it shows and how far to trust it. Point anywhere, or use
// the arrow keys, to read every row at the same moment. Gaps stay gaps: where a
// market was shut or Atlas has no data, the graph says so and draws no line.
// ============================================================================

import { valueAt, type Attack, type Bet, type Dispute, type Line, type Note, type Verified } from '@/services/since';
import { h, replaceChildren } from '@/utils/dom-utils';

const DAY = 86400, HOUR = 3600, LEFT = 40, RIGHT = 62, SIX = 6 * HOUR;
const sec = (iso: string) => new Date(iso).getTime() / 1000;
const date = (t: number, style: Intl.DateTimeFormatOptions) => new Date(t * 1000).toLocaleString('en-GB', { ...style, timeZone: 'UTC' });
const stamp = (t: number) => date(t, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const dayName = (t: number) => date(t, { day: 'numeric', month: 'short' });
const n1 = (v: number) => v.toFixed(1);

/** What one page draws. A row is left out when there's nothing to put in it. */
export interface View {
  odds: { ask: string; how: string; guide: string; high: string; low: string; groups: { kind: 'k-one' | 'k-two'; short: string; of: string; bets: Bet[] }[] } | null;
  price: { ask: string; name: string; unit: string; per: string; guide: string; line: Line } | null;
  ships: { ask: string; how: string; guide: string; sure: string; days: [string, number, number, number?][]; verified: Verified[] } | null;
  attacks: { how: string; list: Attack[] } | null;
  news: { how: string; times: number[]; blocks: Line; began: number };
  disputes: Dispute[];
  notes: Note[];
}

interface Value { text: string; of: string; kind?: string }
interface Lane { id: string; tall: number; title: string; sure: string; weak: boolean; how: string; guide: string; svg: HTMLElement; head: HTMLElement; values: HTMLElement; box: HTMLElement }

export class Timeline {
  readonly el = h('div', { class: 'timeline' });
  private plot = h('div', { class: 'plot', tabindex: '0', role: 'slider', 'aria-label': 'Time. Use the arrow keys to move an hour at a time', 'aria-valuemin': '0', 'aria-valuemax': '100' });
  private time = h('p', { class: 'time' });
  private axis = h('div', { class: 'axis', 'aria-hidden': 'true' });
  private help = h('div', { class: 'guide', role: 'status' });
  private start = h('button', { class: 'learn', onClick: () => this.guide(0) }, 'Show me how to read this');
  private data: View | null = null;
  private days = 7;
  private base = 0;
  private at: number | null = null;
  private from = 0;
  private to = 1;
  private step: number | null = null;
  private lanes: Lane[] = [];
  private shape = '';

  constructor() {
    const pick = (days: number, label: string) => h('button', { 'aria-pressed': String(days === this.days), onClick: (e: Event) => { this.days = days; this.at = null; (e.currentTarget as HTMLElement).parentElement!.querySelectorAll('[aria-pressed]').forEach((b) => b.setAttribute('aria-pressed', String(b === e.currentTarget))); this.draw(); } }, label);
    this.plot.append(this.time, this.axis);
    this.el.append(h('div', { class: 'spans' }, pick(3, '3 days'), pick(7, '7 days'), pick(30, '30 days'), this.start), this.plot);
    const point = (e: PointerEvent) => { const b = this.axis.getBoundingClientRect(); this.move(this.from + ((e.clientX - b.left - LEFT) / (b.width - LEFT - RIGHT)) * (this.to - this.from)); };
    this.plot.addEventListener('pointermove', point);
    this.plot.addEventListener('pointerdown', point);
    this.plot.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') this.move(null); });
    this.plot.addEventListener('keydown', (e) => {
      const way = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
      if (!way || e.target !== this.plot) return;
      e.preventDefault();
      this.move((this.at ?? this.to) + way * HOUR * (e.shiftKey ? 24 : 1));
    });
    this.plot.addEventListener('blur', () => this.move(null));
    new ResizeObserver(() => this.draw()).observe(this.axis);
  }

  set(data: View, base: number): void {
    const lane = (id: string, tall: number, title: string, how: string, guide: string): Lane => {
      const svg = h('div', { class: 'draw', 'aria-hidden': 'true' }), head = h('div', { class: 'says' }), values = h('p', { class: 'values' });
      return { id, tall, title, sure: '', weak: false, how, guide, svg, head, values, box: h('section', { class: `row row-${id}` }, h('div', { class: 'top' }, head, values), svg) };
    };
    const { odds, price, ships, attacks, news } = data, shape = JSON.stringify([odds && [odds.ask, odds.groups.map((g) => g.of)], price?.ask, ships?.ask, !!attacks]);
    this.data = data;
    this.base = base;
    if (shape !== this.shape) {
      if (this.step !== null) this.guide(null);
      this.shape = shape;
      this.at = null;
      this.lanes.forEach((l) => l.box.remove());
      this.lanes = [
        ...(odds ? [lane('odds', 158, odds.ask, odds.how, odds.guide)] : []),
        ...(price ? [lane('price', 104, price.ask, '', price.guide)] : []),
        ...(ships ? [lane('ships', 92, ships.ask, ships.how, ships.guide)] : []),
        ...(attacks ? [lane('attacks', 38, 'When were ships attacked?', attacks.how, 'Each diamond is one attack reported to UKMTO, the UK’s maritime agency. Several close together means a bad few hours. Point at one to read where it was.')] : []),
        lane('news', 60, 'How much is being written about it?', news.how, 'Taller bars mean more headlines. This shows how much attention it’s getting, not how serious it is. Paler bars are from before Atlas was collecting all day, so some headlines are missing.'),
      ];
      this.axis.before(...this.lanes.map((l) => l.box));
    }
    this.draw();
  }

  private get wide(): number { return this.axis.clientWidth; }
  private x(t: number): number { return LEFT + ((t - this.from) / (this.to - this.from)) * (this.wide - LEFT - RIGHT); }
  private inside(t: number): boolean { return t >= this.from && t <= this.to; }

  private path(line: Line, y: (v: number) => number, gap: number, start = this.from, stop = this.to): string {
    let d = '', last = -Infinity;
    for (const [t, v] of line) {
      if (t < Math.max(start, this.from) || t > stop) continue;
      d += `${t - last > gap ? 'M' : 'L'}${n1(this.x(t))} ${n1(y(v))}`;
      last = t;
    }
    return d;
  }

  /** A striped or tinted stretch of time, named if there's room. */
  private stretch(a: number, b: number, tall: number, kind: string, name: string): string {
    const x0 = this.x(Math.max(a, this.from)), x1 = this.x(Math.min(b, this.to)), room = x1 - x0;
    if (room < 2) return '';
    // The reason for a tinted stretch matters, so if it doesn't fit inside, it goes beside it
    if (kind === 'argued' && room <= name.length * 6.6 + 10 && x0 > LEFT + 130) return `<rect class="argued" x="${n1(x0)}" y="0" width="${n1(room)}" height="${tall}"/><text class="mark argued-name" x="${n1(x0 - 7)}" y="${tall - 12}">${name}</text>`;
    return `<rect class="${kind}" x="${n1(x0)}" y="0" width="${n1(room)}" height="${tall}"/>${room > name.length * 6.6 + 10 ? `<text class="mark mid" x="${n1((x0 + x1) / 2)}" y="${kind === 'argued' ? tall - 8 : tall / 2 + 4}">${name}</text>` : ''}`;
  }

  private odds(tall: number): string {
    const y = (v: number) => 6 + (1 - v / 100) * (tall - 12), end = this.wide - RIGHT, out: string[] = [];
    const o = this.data!.odds!, notes = this.data!.notes.filter((n) => n.to > this.from && n.from < this.to), events = new Set(o.groups.flatMap((g) => g.bets.map((b) => b.event)));
    out.push(`<rect class="holds" x="${LEFT}" y="${y(100)}" width="${end - LEFT}" height="${y(50) - y(100)}"/><rect class="breaks" x="${LEFT}" y="${y(50)}" width="${end - LEFT}" height="${y(0) - y(50)}"/>`);
    for (const n of notes) out.push(this.stretch(n.from, n.to, tall, 'argued', 'Rules disputed'));
    for (const d of this.data!.disputes) if (events.has(d.event) && (d.to ?? this.to) > this.from) out.push(this.stretch(d.from, d.to ?? this.to, tall, 'argued', 'Result disputed'));
    for (const v of [0, 50, 100]) out.push(`<path class="grid" d="M${LEFT} ${n1(y(v))}H${end}"/><text class="tick" x="${LEFT - 6}" y="${n1(y(v) + 4)}">${v}%</text>`);
    if (this.x(this.from + this.days * DAY * 0.3) > 120) out.push(`<text class="zone" x="${LEFT + 6}" y="${n1(y(50) - 7)}">${o.high}</text><text class="zone" x="${LEFT + 6}" y="${n1(y(50) + 16)}">${o.low}</text>`);
    const ends: { y: number; text: string; kind: string }[] = [];
    for (const g of o.groups) for (const b of g.bets) {
      const n = notes.find((v) => b.settled && v.theme === b.theme);
      out.push(`<path class="line ${g.kind}" d="${this.path(b.history, y, SIX, this.from, n ? n.from : this.to)}"/>`);
      if (n) out.push(`<path class="line faint ${g.kind}" d="${this.path(b.history, y, SIX, n.from - HOUR, b.settled!.at - 2.5 * HOUR)}"/>`);
      if (b.settled && this.inside(b.settled.at)) out.push(`<path class="ruled" d="M${n1(this.x(b.settled.at) - 5)} ${n1(y(0) - 5)}l10 10m0 -10l-10 10"/>`);
      const last = b.history[b.history.length - 1];
      if (!b.settled && last) { out.push(`<circle class="end ${g.kind}" cx="${n1(this.x(Math.min(last[0], this.to)))}" cy="${n1(y(last[1]))}" r="3.5"/>`); ends.push({ y: y(last[1]), text: g.short, kind: g.kind }); }
    }
    ends.sort((a, b) => a.y - b.y);
    if (ends.length === 2 && ends[1].y - ends[0].y < 16) { const mid = (ends[0].y + ends[1].y) / 2; ends[0].y = mid - 8; ends[1].y = mid + 8; }
    for (const e of ends) out.push(`<text class="name ${e.kind}" x="${end + 9}" y="${n1(e.y + 4)}">${e.text}</text>`);
    return out.join('');
  }

  private price(lane: Lane): string {
    const p = this.data!.price!, tall = lane.tall, line = p.line, seen = line.filter(([t]) => t >= this.from), end = this.wide - RIGHT, out: string[] = [];
    if (seen.length < 2) { lane.how = 'No prices in this stretch.'; return ''; }
    const lo = Math.floor(Math.min(...seen.map((p) => p[1]))), hi = Math.ceil(Math.max(...seen.map((p) => p[1]))), y = (v: number) => 8 + (1 - (v - lo) / (hi - lo || 1)) * (tall - 16);
    lane.how = `${p.name}, in ${p.unit === '€' ? 'euros' : 'US dollars'} ${p.per}. The scale runs from ${p.unit}${lo} to ${p.unit}${hi}, not from zero, so small moves look big.`;
    const shut: [number, number][] = [...line, [this.to, 0] as [number, number]].flatMap(([t], i, all) => (i && t - all[i - 1][0] > 4 * HOUR ? [[all[i - 1][0], t] as [number, number]] : []));
    for (const [a, b] of shut) if (b > this.from) out.push(this.stretch(a, b, tall, 'shut', 'Market shut'));
    for (const v of [lo, hi]) out.push(`<path class="grid" d="M${LEFT} ${n1(y(v))}H${end}"/><text class="tick" x="${LEFT - 6}" y="${n1(y(v) + 4)}">${p.unit}${v}</text>`);
    const d = this.path(line, y, 4 * HOUR);
    for (const part of d.split('M').filter(Boolean)) { const xs = part.split('L'), first = xs[0].split(' ')[0], last = xs[xs.length - 1].split(' ')[0]; if (xs.length > 1) out.push(`<path class="under" d="M${part}L${last} ${tall - 8}L${first} ${tall - 8}Z"/>`); }
    const last = seen[seen.length - 1];
    out.push(`<path class="line oil" d="${d}"/><circle class="end oil" cx="${n1(this.x(last[0]))}" cy="${n1(y(last[1]))}" r="3.5"/>`);
    return out.join('');
  }

  private ships(tall: number): string {
    const s = this.data!.ships!, shown = s.days.filter((c) => sec(c[0]) + DAY > this.from), end = this.wide - RIGHT, out: string[] = [], check = s.verified[0], upTo = sec(s.days[s.days.length - 1][0]) + DAY;
    if (this.to - upTo > 1.5 * DAY) out.push(this.stretch(upTo, this.to, tall, 'shut', 'Not published yet'));
    const most = Math.max(...shown.map((c) => c[1]), check && sec(check.to) > this.from ? check.day : 0, 1), y = (v: number) => tall - (v / most) * (tall - 18);
    for (const [iso, all, tankers] of shown) {
      const t = sec(iso), x = this.x(Math.max(t, this.from)) + 1.5, w = Math.max(1.5, this.x(Math.min(t + DAY, this.to)) - x - 1.5);
      out.push(`<rect class="bar all" x="${n1(x)}" y="${n1(y(all))}" width="${n1(w)}" height="${n1(tall - y(all))}"/><rect class="bar tankers" x="${n1(x)}" y="${n1(y(tankers))}" width="${n1(w)}" height="${n1(tall - y(tankers))}"/>`);
      if (w > 24) out.push(`<text class="count" x="${n1(x + w / 2)}" y="${n1(y(all) - 5)}">${all}</text>`);
    }
    out.push(`<path class="grid" d="M${LEFT} ${tall - 0.5}H${end}"/><text class="tick" x="${LEFT - 6}" y="${tall}">0</text>`);
    for (const v of s.verified) {
      const a = this.x(Math.max(sec(v.from), this.from)), b = this.x(sec(v.to) + DAY);
      if (b > LEFT + 10) out.push(`<path class="checked" d="M${n1(a)} ${n1(y(v.day))}H${n1(b)}"/><text class="mark checked-name" x="${n1(a)}" y="${n1(y(v.day) - 6)}">Checked: ${Math.round(v.day)}+ of all kinds</text>`);
    }
    return out.join('');
  }

  private attacks(tall: number): string {
    return `<path class="grid" d="M${LEFT} ${tall / 2}H${this.wide - RIGHT}"/>${this.data!.attacks!.list.filter((a) => this.inside(a.at)).map((a) => `<path class="attack" data-at="${a.at}" d="M${n1(this.x(a.at))} ${tall / 2 - 9}l7.5 9l-7.5 9l-7.5 -9z"/>`).join('')}`;
  }

  private news(tall: number): string {
    const n = this.data!.news, blocks = n.blocks.filter(([k]) => k + SIX > this.from), end = this.wide - RIGHT, out: string[] = [], began = n.began, first = n.blocks[0]?.[0] ?? Infinity;
    const busy = Math.max(...blocks.map((b) => b[1]), 1), y = (v: number) => tall - (v / busy) * (tall - 18);
    if (first > this.from && first < Infinity) out.push(this.stretch(this.from, first, tall, 'shut', 'Not collected'));
    for (const [k, v] of blocks) {
      const x = this.x(Math.max(k, this.from)) + 1.5, w = Math.max(1.5, this.x(Math.min(k + SIX, this.to)) - x - 1.5);
      out.push(`<rect class="bar news${k < began ? ' partial' : ''}" x="${n1(x)}" y="${n1(y(v))}" width="${n1(w)}" height="${n1(tall - y(v))}"/>`);
      if (w > 14) out.push(`<text class="count" x="${n1(x + w / 2)}" y="${n1(y(v) - 5)}">${v}</text>`);
    }
    out.push(`<path class="grid" d="M${LEFT} ${tall - 0.5}H${end}"/>`);
    return out.join('');
  }

  private trust(): Record<string, [string, boolean]> {
    const first = this.data!.news.blocks[0]?.[0] ?? Infinity;
    return {
      odds: ['Accurate to the hour', false], price: ['Accurate to the hour', false], ships: [this.data!.ships?.sure ?? '', true], attacks: ['Reported attacks only', true],
      news: [first > this.from && first < Infinity ? `Only since ${dayName(first)}` : 'From outlets Atlas follows', true],
    };
  }

  private draw(): void {
    if (!this.data || this.wide < 180) return;
    this.to = Date.now() / 1000;
    this.from = this.to - this.days * DAY;
    const trust = this.trust(), days: number[] = [], room = (this.wide - LEFT - RIGHT) / this.days, every = Math.max(1, Math.ceil(50 / room));
    for (let t = Math.ceil(this.from / DAY) * DAY; t < this.to; t += DAY) days.push(t);
    for (const l of this.lanes) {
      const inner = l.id === 'odds' ? this.odds(l.tall) : l.id === 'price' ? this.price(l) : l.id === 'ships' ? this.ships(l.tall) : l.id === 'attacks' ? this.attacks(l.tall) : this.news(l.tall);
      const lines = days.map((t) => `<path class="day" d="M${n1(this.x(t))} 0V${l.tall}"/>`).join('');
      const base = this.inside(this.base) ? `<path class="base" d="M${n1(this.x(this.base))} 0V${l.tall}"/>` : '';
      l.svg.innerHTML = `<svg width="${this.wide}" height="${l.tall}"><defs><pattern id="stripe-${l.id}" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><path d="M0 0V7"/></pattern><linearGradient id="fade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffb347" stop-opacity=".3"/><stop offset="1" stop-color="#ffb347" stop-opacity="0"/></linearGradient></defs>${lines}${inner.replace(/class="shut"/g, `class="shut" style="fill:url(#stripe-${l.id})"`)}${base}<path class="now"/><g class="dots"></g></svg>`;
      [l.sure, l.weak] = trust[l.id];
      replaceChildren(l.head, h('h4', null, l.title), h('p', null, h('span', { class: l.weak ? 'sure weak' : 'sure' }, l.sure), ` ${l.how}`));
    }
    const seen = this.inside(this.base) ? this.x(this.base) : 0, right = seen > this.wide * 0.6;
    this.axis.innerHTML = `<svg width="${this.wide}" height="40">${days.map((t, i) => (i % every || this.x(t) > this.wide - RIGHT - 30 ? '' : `<text class="date" x="${n1(this.x(t) + 3)}" y="15">${dayName(t)}</text>`)).join('')}${seen ? `<text class="base-name" x="${n1(seen)}" y="34" ${right ? 'text-anchor="end"' : ''}>${right ? 'Changes above are measured from here ▲' : '▲ Changes above are measured from here'}</text>` : ''}</svg>`;
    this.move(this.at);
  }

  /** What each row says at one moment. */
  private readings(now: number, live: boolean): Record<string, Value[]> {
    const d = this.data!, out: Record<string, Value[]> = {};
    if (d.odds) out.odds = d.odds.groups.map((g) => {
      const open = (b: Bet) => valueAt(b.history, now) !== null && !(b.settled && b.settled.at <= now), b = g.bets.find((v) => v.settled && open(v)) ?? g.bets.find(open);
      const argued = b && ((b.settled && d.notes.some((n) => n.theme === b.theme && n.from <= now && n.to >= now)) || d.disputes.some((x) => x.id === b.id && x.from <= now && (x.to ?? Infinity) >= now));
      return b ? { text: `${Math.round(valueAt(b.history, now)!)}%`, of: `${g.of}${b.by ? `, to ${b.by}` : ''}${argued ? ' (rules disputed)' : ''}`, kind: g.kind } : { text: 'No bet', of: g.of, kind: g.kind };
    });
    if (d.price) {
      const p = d.price, price = valueAt(p.line, now), traded = p.line.filter((v) => v[0] <= now).at(-1)?.[0] ?? 0;
      out.price = [price === null ? { text: 'No price', of: '' } : { text: `${p.unit}${price.toFixed(2)}`, of: now - traded > 4 * HOUR ? `last price, market shut since ${date(traded, { weekday: 'short', hour: '2-digit', minute: '2-digit' })}` : p.per, kind: 'k-oil' }];
    }
    if (d.ships) {
      const day = live ? d.ships.days.at(-1) : d.ships.days.find((c) => sec(c[0]) <= now && now < sec(c[0]) + DAY), inward = day?.[3];
      out.ships = [day ? { text: `${day[1]} ships`, of: `on ${dayName(sec(day[0]))}, ${day[2]} of them tankers${inward !== undefined && day[2] ? ` (${inward} going in)` : ''}`, kind: 'k-ships' } : { text: 'Not counted yet', of: '' }];
    }
    if (d.attacks) {
      const hits = d.attacks.list.filter((a) => (live ? a.at > now - DAY && a.at <= now : Math.abs(a.at - now) < Math.max(2 * HOUR, (this.days * DAY) / 110)));
      out.attacks = [hits.length === 1 && !live ? { text: hits[0].ship, of: `${hits[0].place}, ${stamp(hits[0].at)}`, kind: 'k-attacks' } : { text: hits.length ? String(hits.length) : 'None', of: live ? 'in the last 24 hours' : 'around this time', kind: hits.length ? 'k-attacks' : '' }];
    }
    const block = Math.floor(now / SIX) * SIX, first = d.news.blocks[0]?.[0] ?? Infinity;
    out.news = [block < first && !live ? { text: 'Not collected', of: '' } : live ? { text: String(d.news.times.filter((t) => t > now - DAY).length), of: 'in the last 24 hours' }
      : { text: String(d.news.blocks.find((b) => b[0] === block)?.[1] ?? 0), of: `between ${date(block, { hour: '2-digit', minute: '2-digit' })} and ${date(block + SIX, { hour: '2-digit', minute: '2-digit' })}` }];
    return out;
  }

  /** Read every row at one moment. With no moment picked, show the latest. */
  private move(t: number | null): void {
    const d = this.data;
    if (!d) return;
    this.at = t === null ? null : Math.max(this.from, Math.min(this.to, t));
    const live = this.at === null, now = this.at ?? this.to, x = n1(this.x(now)), values = this.readings(now, live);
    replaceChildren(this.time, h('b', null, live ? 'Latest' : `${stamp(now)} UTC`), h('span', null, live ? 'Point at or tap the graph to read any moment' : 'Every row shows this moment'));
    for (const l of this.lanes) {
      l.svg.querySelector('.now')?.setAttribute('d', live ? '' : `M${x} 0V${l.tall}`);
      replaceChildren(l.values, ...values[l.id].map((v) => h('span', { class: v.kind ?? '' }, h('b', null, v.text), v.of)));
      if (l.id === 'attacks') l.svg.querySelectorAll<SVGElement>('.attack').forEach((a) => a.classList.toggle('on', !live && Math.abs(Number(a.dataset.at) - now) < Math.max(2 * HOUR, (this.days * DAY) / 110)));
    }
    this.plot.setAttribute('aria-valuenow', String(Math.round(((now - this.from) / (this.to - this.from)) * 100)));
    this.plot.setAttribute('aria-valuetext', `${stamp(now)} UTC. ${Object.values(values).flat().map((v) => `${v.text} ${v.of}`).join('. ')}`);
  }

  /** One row at a time, in plain words. The last step is how to read them together. */
  private guide(step: number | null): void {
    this.step = step;
    const last = this.lanes.length, lane = step === null ? null : this.lanes[step];
    this.plot.classList.toggle('guiding', !!lane);
    for (const l of this.lanes) l.box.classList.toggle('lit', l === lane);
    this.start.hidden = step !== null;
    if (step === null) { this.help.remove(); this.start.focus({ preventScroll: true }); return; }
    const go = (to: number | null, label: string, main = false) => h('button', { class: main ? 'main' : '', onClick: () => this.guide(to) }, label);
    replaceChildren(this.help, h('small', null, `${step + 1} of ${last + 1}`), h('h4', null, lane ? lane.title : 'Now read straight down'), h('p', null, lane ? lane.guide : 'Pick a moment and look down through every row. If several change together, something probably happened. That still doesn’t prove one caused another, so check the headlines below.'),
      h('div', null, step ? go(step - 1, 'Back') : null, step < last ? go(step + 1, 'Next', true) : null, go(null, step < last ? 'Close' : 'Done', step === last)));
    (lane ? lane.box : this.axis).after(this.help);
    this.help.scrollIntoView({ block: 'nearest', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    this.help.querySelector<HTMLElement>('.main')?.focus({ preventScroll: true });
  }
}
