// ============================================================================
// Atlas Intel — Today's brief
// A few stories, how different countries report them, what was measured, and
// what published odds and forecasts say comes next. Built by feeds/brief.py.
// ============================================================================

import { dataBridge } from '@/services/data-bridge';
import { h, replaceChildren, timeAgo } from '@/utils/dom-utils';
import { sanitizeURL } from '@/utils/sanitize';

interface Report { title: string; url: string; outlet: string; country: string; control: string }
interface Fact { text: string; source: string; date?: string; url?: string; lat?: number; lon?: number; chance?: number; week?: number }
interface Story { title: string; topic: string; countries: string[]; outlets: number; places: string[]; files: [string, string][]; lat: number | null; lon: number | null; new: boolean | null; reports: Report[]; measured: Fact[]; ahead: Fact[] }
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
const day = (iso: string) => new Date(`${iso.slice(0, 10)}T12:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

export class BriefPanel {
  readonly el = h('section', { class: 'brief', 'aria-label': 'Today’s brief' });

  constructor(parent: HTMLElement, private fly: (lat: number, lng: number) => void) {
    parent.appendChild(this.el);
    dataBridge.on('brief', () => { if (this.isOpen) this.render(); });
    window.addEventListener('keydown', (e) => { if (e.key === 'Escape') this.close(); });
  }

  get isOpen(): boolean { return this.el.classList.contains('open'); }
  close(): void { this.el.classList.remove('open'); }
  open(): void { this.render(); this.el.classList.add('open'); this.el.scrollTop = 0; }

  private link(text: string, url?: string): HTMLElement {
    const safe = url ? sanitizeURL(url) : '';
    return safe ? h('a', { href: safe, target: '_blank', rel: 'noopener noreferrer' }, text) : h('span', null, text);
  }

  private render(): void {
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
      h('div', { class: 'money' }, ...b.money.map((m) => this.price(m))),
      ...b.stories.map((s) => this.story(s, b.compared_with)),
      ...(b.recorded?.length ? [this.list('Other events in the last two days', b.recorded.map((e) => this.fact({ text: e.text, url: e.url, source: `${e.reporter}, listed by Wikipedia’s editors`, date: e.date })))] : []),
      ...(b.elections?.length ? [this.list('Elections in the next six weeks', b.elections.map((e) => this.fact({ text: `${e.country}: ${e.what}`, source: 'Wikipedia', date: e.date })))] : []),
      ...(b.notable.length ? [this.list('Also measured or announced', b.notable.map((n) => this.fact(n)))] : []),
      ...(b.odds_moved.length ? [this.list('Odds that moved most this week', b.odds_moved.map((o) => this.fact({ text: o.question, chance: o.chance, week: o.week, url: o.url, source: 'Polymarket' })))] : []),
      ...(b.forecasts_rising.length ? [this.list('Where deadlier fighting is now forecast', b.forecasts_rising.map((f) => this.fact({ text: `${f.country}: about ${Math.round(f.deaths).toLocaleString('en-GB')} deaths a month, up from ${Math.round(f.before).toLocaleString('en-GB')}`, source: 'VIEWS' })))] : []),
      h('footer', null, 'Stories are ranked by how many countries’ press cover them, so events that few outlets report can be missed. Odds show what people are betting, not what will happen.'));
  }

  private price(m: Money): HTMLElement {
    return h('div', { title: `${m.name}, ${day(m.date)}. Source: FRED` }, h('span', null, m.name),
      h('b', null, m.value.toLocaleString('en-GB', { maximumFractionDigits: 2 }), h('small', null, m.unit)),
      h('span', null, `${signed(m.week, m.kind === 'percent' ? 1 : 2)}${m.kind === 'percent' ? '%' : ''} this week`));
  }

  private story(s: Story, compared: string | null): HTMLElement {
    const where = s.places.slice(0, 3).join(', ');
    const status = s.new === null ? '' : s.new ? 'New' : `Also in the ${compared ? day(compared) : 'last'} brief`;
    const reports = s.reports.map((r) => h('li', null, h('span', { class: 'who' }, h('b', null, r.outlet), `${r.country}, ${r.control}`), this.link(r.title, r.url)));
    const more = reports.slice(4);
    return h('article', null,
      h('p', { class: 'meta' }, [s.topic, where, status].filter(Boolean).join(' · ')),
      h('h3', null, s.title),
      h('p', { class: 'reach' }, `Reported in ${s.countries.length} countries`,
        s.lat !== null && s.lon !== null ? h('button', { onClick: () => this.fly(s.lat!, s.lon!) }, 'Show on globe') : null,
        ...s.files.map(([name, iso]) => h('button', { onClick: () => { window.dispatchEvent(new CustomEvent('atlas:country-file', { detail: { iso, name } })); } }, `${name} file`))),
      h('h4', null, 'How it’s being told'), h('ul', { class: 'reports' }, ...reports.slice(0, 4)),
      more.length ? h('details', null, h('summary', null, `${more.length} more`), h('ul', { class: 'reports' }, ...more)) : null,
      ...(s.measured.length ? [h('h4', null, 'Measured in the same countries', h('small', null, 'not necessarily connected')), h('ul', null, ...s.measured.map((f) => this.fact(f)))] : []),
      ...(s.ahead.length ? [h('h4', null, 'What could come next'), h('ul', null, ...s.ahead.map((f) => this.fact(f)))] : []));
  }

  private list(title: string, items: HTMLElement[]): HTMLElement {
    return h('article', null, h('h3', null, title), h('ul', null, ...items));
  }

  private fact(f: Fact): HTMLElement {
    const moved = f.week ? `, ${signed(f.week)} points this week` : '';
    return h('li', { class: f.chance !== undefined ? 'odds' : '' },
      f.chance !== undefined ? h('b', { class: 'chance' }, `${f.chance < 1 ? '<1' : f.chance > 99 ? '>99' : Math.round(f.chance)}%`) : null,
      h('div', null, this.link(f.text, f.url), h('small', null, `${f.source}${f.date ? `, ${day(f.date)}` : ''}${moved}`)));
  }
}
