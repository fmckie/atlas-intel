// ============================================================================
// Atlas Intel — One situation: what changed since you last looked, where the
// sources disagree, and everything on one clock. Built by feeds/situations.py
// ============================================================================

import { Timeline } from '@/components/Timeline';
import { assetNamed, openAsset } from '@/services/why';
import { dataBridge } from '@/services/data-bridge';
import { arrive, changes, headline, matters, type Change, type Situation, type Visit } from '@/services/since';
import { h, replaceChildren, timeAgo } from '@/utils/dom-utils';
import { sanitizeURL } from '@/utils/sanitize';

const SEEN = 'atlas:seen:iran-hormuz', DAY = 86400;
type From = 'visit' | 'day' | 'week';
type Raw = Partial<Record<keyof Omit<Situation, 'generated_at'>, { rows: unknown[] }>> & { generated_at?: string };
const seconds = () => Date.now() / 1000;
const moment = (t: number, timeZone?: string) => new Date(t * 1000).toLocaleString('en-GB', { timeZone, weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
const send = (name: string, detail: unknown) => { window.dispatchEvent(new CustomEvent(name, { detail })); };

/** The feed as the page uses it, or nothing until the first figures have arrived. */
export function situation(): Situation | null {
  const d = dataBridge.getCached<Raw>('situations');
  if (!d?.bets && !d?.oil) return null;
  const rows = <K extends keyof Omit<Situation, 'generated_at'>>(k: K) => (d[k]?.rows ?? []) as Situation[K];
  return { generated_at: d.generated_at ?? '', bets: rows('bets'), oil: rows('oil'), attacks: rows('attacks'), crossings: rows('crossings'), verified: rows('verified'), headlines: rows('headlines'), findings: rows('findings'), notes: rows('notes') as Situation['notes'] };
}

const doubted = (s: Situation) => s.findings.some((f) => f.id === 'settled');

function saved(): Visit | null {
  try { return JSON.parse(localStorage.getItem(SEEN) ?? 'null') as Visit | null; } catch { return null; }
}
const keep = (v: Visit) => { try { localStorage.setItem(SEEN, JSON.stringify(v)); } catch { /* private window: every visit is a first one */ } };

/** For other pages: how many things have changed since this one was last open. */
export function waiting(): { count: number; first: boolean; top: string } | null {
  const s = situation(), now = seconds();
  if (!s) return null;
  const v = arrive(saved(), now), all = changes(s, v.base ?? now - DAY, now), from = v.base ? 'since you last looked' : 'in the last 24 hours';
  return { count: all.filter((c) => matters(c) && c.id !== 'headlines').length, first: !v.base, top: headline(all, from, doubted(s)) };
}

export class SituationPanel {
  readonly el = h('section', { class: 'brief situation', 'aria-label': 'Iran and Hormuz' });
  private timeline = new Timeline();
  private visit: Visit = { base: null, last: 0 };
  private from: From = 'visit';
  private timer = 0;

  constructor(parent: HTMLElement) {
    parent.appendChild(this.el);
    dataBridge.on('situations', () => { if (this.isOpen) this.render(); });
    window.addEventListener('keydown', (e) => { if (e.key === 'Escape') this.close(); });
    window.addEventListener('pagehide', () => { if (this.isOpen) this.stamp(); });
  }

  get isOpen(): boolean { return this.el.classList.contains('open'); }

  open(): void {
    if (!this.isOpen) {
      this.visit = arrive(saved(), seconds());
      this.from = this.visit.base ? 'visit' : 'day';
      keep(this.visit);
      window.clearInterval(this.timer);
      this.timer = window.setInterval(() => { if (document.visibilityState === 'visible') this.stamp(); }, 30_000);
    }
    this.el.classList.add('open', 'fresh');
    this.el.scrollTop = 0;
    this.render();
    const s = situation();
    send('atlas:situation', { attacks: (s?.attacks ?? []).filter((a) => a.at > seconds() - 7 * DAY) });
  }

  close(): void {
    if (!this.isOpen) return;
    this.stamp();
    window.clearInterval(this.timer);
    this.el.classList.remove('open', 'fresh');
    send('atlas:situation', null);
  }

  private stamp(): void { this.visit.last = seconds(); keep(this.visit); }

  private since(): number { return this.from === 'visit' && this.visit.base ? this.visit.base : seconds() - (this.from === 'week' ? 7 : 1) * DAY; }

  private link(text: string, url: string): HTMLElement { return h('a', { href: sanitizeURL(url), target: '_blank', rel: 'noopener noreferrer' }, text); }

  private row(c: Change): HTMLElement {
    const name = c.id === 'oil' ? h('button', { class: 'go', title: 'See why oil moved', onClick: () => openAsset('oil') }, c.name) : c.url ? this.link(c.name, c.url) : h('span', null, c.name);
    return h('li', { class: c.tone }, name, h('p', null, c.before ? h('span', null, c.before) : null, c.before ? h('i', { 'aria-label': 'to' }, '→') : null, h('b', null, c.after)), h('small', null, c.note));
  }

  private render(): void {
    const s = situation(), now = seconds(), top = this.el.scrollTop;
    const close = h('button', { class: 'close', 'aria-label': 'Close Iran and Hormuz', onClick: () => this.close() }, '×');
    if (!s) return replaceChildren(this.el, h('header', null, h('h2', null, 'Iran and Hormuz'), close), h('p', { class: 'empty' }, 'The first figures are being collected. This takes a minute or two.'));
    const since = this.since(), all = changes(s, since, now), big = all.filter(matters), small = all.filter((c) => !matters(c));
    const words = this.from === 'visit' ? 'since you last looked' : this.from === 'day' ? 'in the last 24 hours' : 'in the last seven days';
    const pick = (from: From, label: string) => h('button', { 'aria-pressed': String(from === this.from), onClick: () => { this.from = from; this.render(); } }, label);
    const rolled = assetNamed('oil')?.note;
    const fresh = s.headlines.filter((n) => new Date(n.published).getTime() / 1000 > since), older = s.headlines.filter((n) => !fresh.includes(n));
    const firsts = [...new Map([...fresh].reverse().map((n) => [n.outlet, n])).values()].reverse(), shown = (firsts.length ? firsts : older).slice(0, 6), rest = s.headlines.filter((n) => !shown.includes(n)).slice(0, 40);
    const report = (n: Situation['headlines'][number]) => h('li', null, h('span', { class: 'who' }, h('b', null, n.outlet), `${n.country}, ${n.control}`), h('span', null, this.link(n.title, n.url), h('small', null, timeAgo(new Date(n.published).getTime()))));

    replaceChildren(this.el,
      h('header', null, h('div', null, h('h2', null, 'Iran and Hormuz'), h('p', null, s.generated_at ? `Updated ${timeAgo(new Date(s.generated_at).getTime())}` : 'Updating now')), close),
      h('div', { class: 'spans' }, this.visit.base ? pick('visit', 'Since you last looked') : null, pick('day', '24 hours'), pick('week', '7 days')),
      h('p', { class: 'answer' }, headline(all, words, doubted(s))),
      h('p', { class: 'dial-note' }, this.from === 'visit' && this.visit.base ? `You last looked on ${moment(this.visit.base)}.` : this.visit.base ? '' : 'Next time you open this page, it will compare with this visit.'),
      big.length ? h('ul', { class: 'since' }, ...big.map((c) => this.row(c))) : '',
      small.length ? h('p', { class: 'aside' }, `Little changed: ${small.map((c) => `${c.name} (${c.before && c.before === c.after ? c.after : c.before ? `${c.before} to ${c.after}` : c.after.toLowerCase()})`).join(', ')}.`) : '',
      rolled && big.some((c) => c.id === 'oil') ? h('p', { class: 'aside' }, 'Brent has just switched to a new monthly contract, which can move the quoted price by itself.') : '',
      s.findings.length ? h('article', null, h('h3', null, 'Where the sources disagree'), ...s.findings.map((f) => h('div', { class: 'finding' }, h('h4', null, f.title), h('p', null, f.text),
        f.links.length ? h('ul', null, ...f.links.map((l) => h('li', null, this.link(l.text, l.url), h('small', null, l.by)))) : null))) : '',
      h('article', null, h('h3', null, 'Everything on one timeline'), this.timeline.el,
        ...(s.notes ?? []).filter((n) => n.to > now - 30 * DAY).map((n) => h('div', { class: 'finding noted' }, h('h4', null, `${n.title}, ${moment(n.from, 'UTC')} UTC`), h('p', null, n.text), h('ul', null, h('li', null, this.link(n.by, n.url), h('small', null, 'Note drafted with AI from this article')))))),
      s.attacks.length ? h('article', null, h('h3', null, 'Latest attacks on ships'), h('ul', { class: 'attacks' }, ...s.attacks.slice(0, 4).map((a) => h('li', null, h('button', { class: 'go', onClick: () => send('atlas:fly-to', { lat: a.lat, lng: a.lon, alt: 0.35 }) }, `${a.ship}, ${a.place}`), h('p', null, a.text), h('small', null, `${moment(a.at, 'UTC')} UTC. ${a.id}`))))) : '',
      h('article', null, h('h3', null, fresh.length ? `${fresh.length} headlines ${words}` : 'Latest headlines'), h('ul', { class: 'reports' }, ...shown.map(report)), rest.length ? h('details', null, h('summary', null, `${rest.length} more`), h('ul', { class: 'reports' }, ...rest.map(report))) : null),
      h('footer', null, 'Odds show what people are betting, not what will happen. Two things moving together doesn’t prove one caused the other. Odds: Polymarket. Oil: Yahoo Finance. Daily ships: hormuz.data-tracking.net (CC BY 4.0). Verified ships: UKMTO, through straits.live. Attacks: UKMTO (Open Government Licence), through hormuz.data-tracking.net. This isn’t financial advice.'));
    this.timeline.set(s, since);
    this.el.scrollTop = top;
  }
}
