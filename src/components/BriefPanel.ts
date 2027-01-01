// ============================================================================
// Atlas Intel — Today's brief
// A few stories, how different countries report them, what was measured, and
// what published odds and forecasts say comes next. Built by feeds/brief.py.
// ============================================================================

import { dial, weeks } from '@/components/dial';
import { briefing } from '@/services/briefing';
import { followed } from '@/services/situations';
import { dataBridge } from '@/services/data-bridge';
import { assets, openAsset, type Asset } from '@/services/why';
import { h, replaceChildren, timeAgo } from '@/utils/dom-utils';
import { sanitizeURL } from '@/utils/sanitize';

interface Report { title: string; url: string; outlet: string; country: string; control: string }
interface Fact { text: string; source: string; date?: string; url?: string; lat?: number; lon?: number; chance?: number; week?: number }
interface Story { title: string; topic: string; countries: string[]; outlets: number; places: string[]; files: [string, string][]; lat: number | null; lon: number | null; spot?: string | null; from?: [string, string][]; new: boolean | null; reports: Report[]; measured: Fact[]; ahead: Fact[]; events?: (Fact & { id: string })[]; wording?: Wording[]; supplies?: Supply[] }
interface Wording { subject: string; words: { word: string; outlets: string[] }[] }
interface Company { symbol: string; name: string; effect: number }
interface Supply { good: string; year: number; why: string[]; price: { price: number; week: number; unit: string }; buyers: { name: string; share: number }[]; rose: Company[]; fell: Company[] }
interface Money { name: string; unit: string; kind: string; date: string; value: number; week: number }
interface Brief {
  generated_at: string; date: string; compared_with: string | null; stories: Story[]; notable: Fact[]; money: Money[];
  odds_moved: { question: string; chance: number; week: number; url: string }[];
  recorded?: { date: string; topic: string; text: string; url: string; reporter: string }[];
  elections?: { date: string; country: string; what: string }[];
  forecasts_rising: { country: string; deaths: number; before: number }[];
  press: { headlines: number; answered: number; outlets: number };
}

const signed = (v: number, digits = 0) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(digits)}`;
/** "$85.44 a barrel", not "85.44 $ a barrel". */
const cost = (v: number, unit: string) => { const n = v.toLocaleString('en-GB', { maximumFractionDigits: 2 }), sign = /^[$€£] /.test(unit) ? unit[0] : ''; return `${sign}${n} ${sign ? unit.slice(2) : unit}`; };
const day = (iso: string) => new Date(`${iso.slice(0, 10)}T12:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

export class BriefPanel {
  readonly el = h('section', { class: 'brief', 'aria-label': 'Today’s brief' });

  constructor(parent: HTMLElement, private show: (id: string) => void) {
    parent.appendChild(this.el);
    dataBridge.on('brief', () => { if (this.isOpen) this.render(); });
    dataBridge.on('briefing', () => { if (this.isOpen && !this.el.querySelector('.begin')) this.render(); });
    window.addEventListener('keydown', (e) => { if (e.key === 'Escape') this.close(); });
  }

  get isOpen(): boolean { return this.el.classList.contains('open'); }
  close(): void {
    if (!this.isOpen) return;
    this.el.classList.remove('open');
    this.reading = null;
    window.dispatchEvent(new CustomEvent('atlas:story', { detail: null }));
  }
  open(): void { this.el.classList.add('open', 'fresh'); this.render(); this.el.scrollTop = 0; }

  private reading: string | null = null;
  /** Turn the globe to a story, and mark the countries whose press reported it. */
  private follow(s: Story): void {
    this.reading = s.title;
    if (!this.isOpen || s.lat === null || s.lon === null) return;
    const from = (s.from ?? []).map(([name, iso]) => ({ name, iso, outlets: s.reports.filter((r) => r.country === name).map((r) => r.outlet) }));
    window.dispatchEvent(new CustomEvent('atlas:story', { detail: { lat: s.lat, lng: s.lon, name: s.spot ?? s.places[0], from } }));
  }

  private shown = new Map<string, string>(); // goods already explained under an earlier story

  private link(text: string, url?: string): HTMLElement {
    const safe = url ? sanitizeURL(url) : '';
    return safe ? h('a', { href: safe, target: '_blank', rel: 'noopener noreferrer' }, text) : h('span', null, text);
  }

  private render(): void {
    this.shown.clear();
    const b = dataBridge.getCached<Brief>('brief');
    const close = h('button', { class: 'close', 'aria-label': 'Close brief', onClick: () => this.close() }, '×');
    if (!b) {
      replaceChildren(this.el, h('header', null, h('h2', null, 'Today’s brief'), close), h('p', { class: 'empty' }, 'The first brief is being put together. This takes a minute or two.'));
      return;
    }
    const date = new Date(b.generated_at).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
    replaceChildren(this.el,
      h('header', null, h('div', null, h('h2', null, date),
        h('p', null, `${b.press.headlines.toLocaleString('en-GB')} headlines from ${b.press.answered} outlets, updated ${timeAgo(new Date(b.generated_at).getTime())}`)), close),
      h('div', { class: 'money' }, ...(assets().length ? [...assets()].filter((a) => !a.quiet).sort((x, y) => Math.abs(y.week) - Math.abs(x.week)).slice(0, 6).map((a) => this.asset(a)) : b.money.map((m) => this.price(m)))),
      this.start(),
      h('h3', { class: 'rest' }, 'Most widely reported'),
      ...b.stories.map((s) => this.story(s, b.compared_with, b.press.answered)),
      ...(b.recorded?.length ? [this.list('Other events in the last two days', b.recorded.map((e) => this.fact({ text: e.text, url: e.url, source: `${e.reporter}, listed by Wikipedia’s editors`, date: e.date })))] : []),
      ...(b.elections?.length ? [this.list('Elections in the next six weeks', b.elections.map((e) => this.fact({ text: `${e.country}: ${e.what}`, source: 'Wikipedia', date: e.date })))] : []),
      ...(b.notable.length ? [this.list('Also measured or announced', b.notable.map((n) => this.fact(n)))] : []),
      ...(b.odds_moved.length ? [this.list('Odds that moved most this week', b.odds_moved.map((o) => this.fact({ text: o.question, chance: o.chance, week: o.week, url: o.url, source: 'Polymarket' })))] : []),
      ...(b.forecasts_rising.length ? [this.list('Where deadlier fighting is now forecast', b.forecasts_rising.map((f) => this.fact({ text: `${f.country}: about ${Math.round(f.deaths).toLocaleString('en-GB')} deaths a month, up from ${Math.round(f.before).toLocaleString('en-GB')}`, source: 'VIEWS' })))] : []),
      h('footer', null, 'Stories are ranked by how many countries’ press cover them, so events that few outlets report can be missed. Odds show what people are betting, not what will happen.'));
  }

  /** The way into the guided briefing, and to the full list of conflicts. */
  private start(): HTMLElement | string {
    const all = briefing();
    if (!all.length) return '';
    const names = all.map((s) => s.name), minutes = Math.max(2, Math.round(all.length * 1.2));
    return h('div', null, h('button', { class: 'begin', onClick: () => window.dispatchEvent(new CustomEvent('atlas:start-briefing', { detail: null })) },
      h('span', null, h('b', null, all.length === 1 ? 'One story to know this morning' : `${['Two', 'Three', 'Four', 'Five'][all.length - 2]} stories to know today`), h('span', { class: 'names' }, `${names.length > 1 ? `${names.slice(0, -1).join(', ')}, and ${names[names.length - 1]}` : names[0]}. About ${minutes} minutes.`)), h('span', { class: 'go' }, 'Start briefing')),
      h('button', { class: 'all', onClick: () => window.dispatchEvent(new CustomEvent('atlas:open-conflicts', { detail: null })) }, `See all ${followed().length} conflicts`));
  }

  private asset(a: Asset): HTMLElement {
    const w = weeks(a.history, a.week);
    return h('button', { title: 'See why', onClick: () => openAsset(a.id) }, dial(a.week / w.most, w.usual / w.most, a.week >= 0 ? 'up' : 'down', `${signed(a.week, 1)}%`), h('b', null, a.name), h('span', null, a.why[0] ? `${a.why[0].cause[0].toUpperCase()}${a.why[0].cause.slice(1)}` : 'No clear reason given'));
  }

  private price(m: Money): HTMLElement {
    return h('div', { title: `${m.name}, ${day(m.date)}. Source: FRED` }, h('span', null, m.name),
      h('b', null, m.value.toLocaleString('en-GB', { maximumFractionDigits: 2 }), h('small', null, m.unit)),
      h('span', null, `${signed(m.week, m.kind === 'percent' ? 1 : 2)}${m.kind === 'percent' ? '%' : ''} this week`));
  }

  private story(s: Story, compared: string | null, answered: number): HTMLElement {
    const where = s.places.slice(0, 3).join(', ');
    const status = s.new === null ? '' : s.new ? 'New' : `Also in the ${compared ? day(compared) : 'last'} brief`;
    const reports = s.reports.map((r) => h('li', null, h('span', { class: 'who' }, h('b', null, r.outlet), `${r.country}, ${r.control}`), this.link(r.title, r.url)));
    const more = reports.slice(4);
    const of = Math.max(answered, s.outlets), share = h('i', null);
    share.style.width = `${(s.outlets / of) * 100}%`;
    const head = h('button', { 'aria-expanded': String(s.title === this.reading) }, h('p', { class: 'meta' }, [s.topic, where, status].filter(Boolean).join(' · ')), h('h3', null, s.title), h('span', { class: 'where' }, h('small', null, `${s.outlets} of ${of} outlets`), h('span', { class: 'share', 'aria-hidden': 'true' }, share)));
    const el = h('article', { class: `tale${s.title === this.reading ? ' open' : ''}` }, head, h('div', { class: 'inside' },
      h('p', { class: 'reach' }, `Reported in ${s.countries.length} countries`,
        ...s.files.map(([name, iso]) => h('button', { onClick: () => { window.dispatchEvent(new CustomEvent('atlas:country-file', { detail: { iso, name } })); } }, `${name} file`))),
      h('h4', null, 'How it’s being told'), h('ul', { class: 'reports' }, ...reports.slice(0, 4)),
      more.length ? h('details', null, h('summary', null, `${more.length} more`), h('ul', { class: 'reports' }, ...more)) : null,
      ...(s.wording?.length ? [h('h4', null, 'The words they chose', h('small', null, 'from the headlines, not scored')), h('ul', { class: 'words' }, ...s.wording.map((w) => h('li', null, h('span', null, w.subject), h('div', null, ...w.words.map((x) => h('p', null, h('b', null, x.word), ` ${x.outlets.join(', ')}`))))))] : []),
      ...(s.events?.length ? [h('h4', null, 'Real things it names'), h('ul', null, ...s.events.map((e) => h('li', null, h('div', null, h('button', { class: 'go', onClick: () => this.show(e.id) }, e.text), h('small', null, `${e.source}${e.date ? `, ${day(e.date)}` : ''}`)))))] : []),
      ...(s.measured.length ? [h('h4', null, 'Measured in the same countries', h('small', null, 'not necessarily connected')), h('ul', null, ...s.measured.map((f) => this.fact(f)))] : []),
      ...this.supplies(s.supplies ?? []),
      ...(s.ahead.length ? [h('h4', null, 'What could come next'), h('ul', null, ...s.ahead.map((f) => this.fact(f)))] : [])));
    head.addEventListener('click', () => {
      const on = el.classList.toggle('open');
      head.setAttribute('aria-expanded', String(on));
      if (!on) { if (this.reading === s.title) this.reading = null; return; }
      this.el.querySelectorAll('.tale.open').forEach((x) => { if (x !== el) { x.classList.remove('open'); x.querySelector('button')!.setAttribute('aria-expanded', 'false'); } });
      this.follow(s);
      el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    });
    return el;
  }

  /** Goods these countries sell the world, today's price, and who that touches. */
  private supplies(all: Supply[]): HTMLElement[] {
    if (!all.length) return [];
    const why = (u: Supply) => `${u.why.join('. ')}.`, repeat: string[] = [], blocks: HTMLElement[] = [];
    for (const u of all) {
      const before = this.shown.get(u.good);
      if (before === undefined) {
        this.shown.set(u.good, why(u));
        blocks.push(h('div', { class: 'supply' },
          h('p', { class: 'price' }, h('b', null, u.good), h('span', null, `${cost(u.price.price, u.price.unit)}, ${signed(u.price.week, 1)}% this week`)),
          h('p', null, why(u)),
          h('p', null, `Biggest buyers in ${u.year}: ${u.buyers.map((b) => `${b.name} (${Math.round(b.share)}%)`).join(', ')}.`),
          this.companies('Shares that have tended to rise with it', u.rose), this.companies('Shares that have tended to fall when it rises', u.fell)));
      } else if (before === why(u)) repeat.push(u.good);
      else blocks.push(h('div', { class: 'supply' }, h('p', { class: 'price' }, h('b', null, u.good)), h('p', null, `${why(u)} Its price and companies are under an earlier story.`)));
    }
    if (repeat.length) blocks.push(h('p', { class: 'again' }, `${repeat.join(' and ')}: the same as in an earlier story about these countries.`));
    return [h('h4', null, 'What it could affect'), ...blocks, ...(all.some((u) => u.rose.length + u.fell.length) && !blocks.every((b) => b.className === 'again') ? [h('small', { class: 'caution' }, 'Based on two years of weekly prices, with the wider market’s own moves taken out. That isn’t proof of a cause, and it doesn’t mean this story moved them.')] : [])];
  }

  private companies(label: string, rows: Company[]): HTMLElement | null {
    if (!rows.length) return null;
    return h('p', null, `${label}: `, ...rows.flatMap((c, i) => [i ? ', ' : '', h('button', { class: 'go', onClick: () => { window.dispatchEvent(new CustomEvent('atlas:stock-file', { detail: { symbol: c.symbol, name: c.name } })); } }, c.name)]), '.');
  }

  private list(title: string, items: HTMLElement[]): HTMLElement {
    return h('details', { class: 'more-list' }, h('summary', null, title, h('small', null, String(items.length))), h('ul', null, ...items));
  }

  private fact(f: Fact): HTMLElement {
    const moved = f.week ? `, ${signed(f.week)} points this week` : '';
    return h('li', { class: f.chance !== undefined ? 'odds' : '' },
      f.chance !== undefined ? h('b', { class: 'chance' }, `${f.chance < 1 ? '<1' : f.chance > 99 ? '>99' : Math.round(f.chance)}%`) : null,
      h('div', null, this.link(f.text, f.url), h('small', null, `${f.source}${f.date ? `, ${day(f.date)}` : ''}${moved}`)));
  }
}
