// ============================================================================
// Atlas Intel — Panels that list live figures
// Every one reads a feed. If the feed has nothing, the panel says so.
// ============================================================================

import { Panel } from '@/components/Panel';
import { dataBridge } from '@/services/data-bridge';
import { h, replaceChildren, timeAgo } from '@/utils/dom-utils';
import { assetNamed, openAsset } from '@/services/why';
import { sanitizeURL } from '@/utils/sanitize';

type Rec = Record<string, unknown>;
interface Line { open?: () => void; name: string; note?: string | null; value: string; change?: number; url?: string }
interface Group { title?: string; lines: Line[] }
interface Spec { id: string; title: string; icon: string; description: string; feed: string; parts: string[]; source: string; empty: string; build: (rows: (part: string) => Rec[], data: Rec) => Group[] }

const n = (v: unknown) => (typeof v === 'number' ? v : 0);
const f = (v: unknown, digits = 0) => n(v).toLocaleString('en-GB', { minimumFractionDigits: digits, maximumFractionDigits: digits });
const price = (v: unknown) => f(v, n(v) < 10 ? 3 : n(v) < 1000 ? 2 : 0);
const day = (v: unknown) => new Date(`${String(v).slice(0, 10)}T12:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const names = new Intl.DisplayNames(['en'], { type: 'region' });
const country = (iso2: string) => { try { return names.of(iso2) ?? iso2; } catch { return iso2; } };
const HOME: Record<string, string> = { USA: 'US', GBR: 'GB', DEU: 'DE', FRA: 'FR', ESP: 'ES', ITA: 'IT', POL: 'PL', JPN: 'JP', HKG: 'HK', CHN: 'CN', IND: 'IN', KOR: 'KR', TWN: 'TW', IDN: 'ID', AUS: 'AU', BRA: 'BR', MEX: 'MX', CAN: 'CA', ISR: 'IL', SAU: 'SA', TUR: 'TR', ZAF: 'ZA', EGY: 'EG' };

const SPECS: Spec[] = [
  { id: 'markets', title: 'Stock markets', icon: '📈', description: 'Share indexes by country', feed: 'shares', parts: ['indexes'], source: 'Yahoo Finance, change over a week', empty: 'No share prices yet',
    build: (rows) => [{ lines: rows('indexes').sort((a, b) => n(a.week) - n(b.week)).map((r) => ({ name: country(HOME[String(r.iso)] ?? ''), note: String(r.name), value: price(r.price), change: n(r.week) })) }] },
  { id: 'commodities', title: 'Commodities', icon: '🛢️', description: 'Energy, metals and food prices', feed: 'shares', parts: ['goods'], source: 'Yahoo Finance futures, change over a week. A price can jump when one contract ends and the next begins', empty: 'No prices yet',
    build: (rows) => ['Energy', 'Metals', 'Food'].map((g) => ({ title: g, lines: rows('goods').filter((r) => r.group === g).map((r) => { const a = assetNamed(String(r.symbol)); return { name: String(r.name), note: String(r.unit), value: price(r.price), change: a ? a.week : n(r.week), open: a && (() => openAsset(a.id)) }; }) })) },
  { id: 'currencies', title: 'Currencies', icon: '💱', description: 'Currencies that moved most against the US dollar', feed: 'shares', parts: ['currencies'], source: 'Yahoo Finance, per US dollar, change in value over a month', empty: 'No exchange rates yet',
    build: (rows) => {
      // The feed counts currency per dollar, so a rise there is a fall in the currency's value
      const all = rows('currencies').map((r) => ({ name: String(r.code), value: price(r.price), change: (100 / (100 + n(r.month)) - 1) * 100 })).sort((a, b) => a.change - b.change);
      return [{ title: 'Weakened most', lines: all.slice(0, 7) }, { title: 'Strengthened most', lines: all.slice(-7).reverse() }];
    } },
  { id: 'predictions', title: 'Betting odds', icon: '🎲', description: 'What people are betting will happen', feed: 'world', parts: ['odds', 'betting'], source: 'Polymarket and Kalshi. These show what people are betting, not what will happen', empty: 'No odds yet',
    build: (rows) => [
      { title: 'Economy', lines: rows('betting').map((r) => ({ name: String(r.question), value: `${Math.round(n(r.chance))}%`, url: String(r.url) })) },
      { title: 'World', lines: rows('odds').sort((a, b) => n(b.traded) - n(a.traded)).slice(0, 14).map((r) => ({ name: String(r.question), note: r.week ? `${n(r.week) > 0 ? '+' : '−'}${Math.abs(n(r.week))} points this week` : null, value: `${Math.round(n(r.chance))}%`, url: String(r.url) })) }] },
  { id: 'displacement', title: 'People displaced', icon: '🧳', description: 'People forced from their homes in the last 90 days', feed: 'places', parts: ['displaced'], source: 'IDMC, last 90 days. The same person can be counted more than once', empty: 'No figures yet',
    build: (rows) => ['Conflict', 'Disaster'].map((cause) => {
      const total = new Map<string, number>();
      rows('displaced').filter((r) => r.cause === cause).forEach((r) => total.set(String(r.country), (total.get(String(r.country)) ?? 0) + n(r.people)));
      return { title: cause === 'Conflict' ? 'By conflict' : 'By disasters', lines: [...total].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([name, people]) => ({ name, value: f(people) })) };
    }) },
  { id: 'elections', title: 'Elections ahead', icon: '🗳️', description: 'National elections in the next eight months', feed: 'countries', parts: ['elections'], source: 'Wikipedia. Dates can change', empty: 'No dates yet',
    build: (rows) => [{ lines: rows('elections').map((r) => ({ name: String(r.country), note: String(r.what), value: day(r.date) })) }] },
  { id: 'traffic', title: 'Traffic', icon: '🚦', description: 'Delays now at US airports, US borders and on London roads', feed: 'places', parts: ['airports', 'borders', 'roads'], source: 'FAA, US Customs and Border Protection, Transport for London', empty: 'No delays reported',
    build: (rows) => [
      { title: 'US airport delays', lines: rows('airports').filter((r) => !/closure/i.test(String(r.kind))).map((r) => ({ name: String(r.airport), note: `${r.kind}: ${String(r.reason).replace(/^\w+:/, '').toLowerCase()}`, value: String(r.wait ?? '') })) },
      { title: 'Longest US border waits, cars', lines: rows('borders').filter((r) => n(r.cars) > 0).sort((a, b) => n(b.cars) - n(a.cars)).slice(0, 8).map((r) => ({ name: [r.port, r.crossing].filter(Boolean).join(', '), note: r.border === 'MEX' ? 'From Mexico' : 'From Canada', value: `${f(r.cars)} min` })) },
      { title: 'London roads, serious delays', lines: rows('roads').slice(0, 6).map((r) => ({ name: String(r.place), note: String(r.kind), value: String(r.severity) })) }] },
];

class LivePanel extends Panel {
  constructor(private spec: Spec) {
    super({ id: spec.id, title: spec.title, icon: spec.icon, description: spec.description, defaultOpen: false });
    this.el.style.width = '360px';
    dataBridge.on(spec.feed, () => this.render());
    this.render();
  }

  protected render(): void {
    const data = dataBridge.getCached<Rec>(this.spec.feed) ?? {};
    const groups = this.spec.build((part) => [...(((data[part] as Rec)?.rows ?? []) as Rec[])], data).filter((g) => g.lines.length);
    replaceChildren(this.body, ...(groups.length ? groups.map((g) => h('section', { class: 'live-lines' }, g.title ? h('h3', null, g.title) : null, ...g.lines.map((l) => this.line(l)))) : [h('p', { class: 'live-empty' }, this.spec.empty)]));
    const at = (data[this.spec.parts[0]] as Rec)?.fetched;
    this.setFooter(`${this.spec.source}${at ? ` · ${timeAgo(new Date(String(at)).getTime())}` : ''}`);
  }

  private line(l: Line): HTMLElement {
    const name = l.open ? h('button', { class: 'go', title: 'See why it moved', onClick: l.open }, l.name) : l.url ? h('a', { href: sanitizeURL(l.url), target: '_blank', rel: 'noopener noreferrer' }, l.name) : l.name;
    return h('div', null, h('span', null, name, l.note ? h('small', null, l.note) : null), h('b', null, l.value),
      l.change === undefined ? null : h('i', { class: l.change >= 0 ? 'up' : 'down' }, `${l.change >= 0 ? '+' : '−'}${Math.abs(l.change).toFixed(1)}%`));
  }

  protected onOpen(): void {
    this.render();
  }

  async refresh(): Promise<void> {
    this.render();
  }
}

export const livePanels = (): Panel[] => SPECS.map((spec) => new LivePanel(spec));
