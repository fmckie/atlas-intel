// ============================================================================
// Atlas Intel — One conflict: what changed since you last looked, where the
// sources disagree, and everything on one clock. The same page for all of them
// ============================================================================

import { Timeline } from '@/components/Timeline';
import { dataBridge } from '@/services/data-bridge';
import { arrive, changes, headline, matters, type Change, type Headline, type Visit } from '@/services/since';
import { doubted, followed, IRAN, keep, saved, type Conflict, type Followed } from '@/services/situations';
import { assetNamed, openAsset } from '@/services/why';
import { h, replaceChildren, timeAgo } from '@/utils/dom-utils';
import { sanitizeURL } from '@/utils/sanitize';

const DAY = 86400;
type From = 'visit' | 'day' | 'week';
const seconds = () => Date.now() / 1000;
const moment = (t: number, timeZone?: string) => new Date(t * 1000).toLocaleString('en-GB', { timeZone, weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
const month = (iso: string) => new Date(`${iso}T12:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
const send = (name: string, detail: unknown) => { window.dispatchEvent(new CustomEvent(name, { detail })); };
const f = (n: number) => Math.round(n).toLocaleString('en-GB');

export class SituationPanel {
  readonly el = h('section', { class: 'brief situation', 'aria-label': 'Conflict' });
  private timeline = new Timeline();
  private id = IRAN;
  private visit: Visit = { base: null, last: 0 };
  private from: From = 'visit';
  private timer = 0;

  constructor(parent: HTMLElement) {
    parent.appendChild(this.el);
    for (const feed of ['situations', 'conflicts']) dataBridge.on(feed, () => { if (this.isOpen) this.render(); });
    window.addEventListener('keydown', (e) => { if (e.key === 'Escape') this.close(); });
    window.addEventListener('pagehide', () => { if (this.isOpen) this.stamp(); });
  }

  get isOpen(): boolean { return this.el.classList.contains('open'); }

  open(id: string = IRAN): void {
    if (this.isOpen && id !== this.id) this.close();
    if (!this.isOpen) {
      this.id = id;
      this.visit = arrive(saved(id), seconds());
      this.from = this.visit.base ? 'visit' : 'day';
      keep(id, this.visit);
      window.clearInterval(this.timer);
      this.timer = window.setInterval(() => { if (document.visibilityState === 'visible') this.stamp(); }, 30_000);
    }
    this.el.classList.add('open', 'fresh');
    this.el.scrollTop = 0;
    this.render();
    const p = this.page();
    send('atlas:situation', p && { id, name: p.name, at: p.at, attacks: p.s.attacks.filter((a) => a.at > seconds() - 7 * DAY) });
  }

  close(): void {
    if (!this.isOpen) return;
    this.stamp();
    window.clearInterval(this.timer);
    this.el.classList.remove('open', 'fresh');
    send('atlas:situation', null);
  }

  private page(): Followed | undefined { return followed().find((p) => p.id === this.id); }
  private stamp(): void { this.visit.last = seconds(); keep(this.id, this.visit); }
  private since(): number { return this.from === 'visit' && this.visit.base ? this.visit.base : seconds() - (this.from === 'week' ? 7 : 1) * DAY; }
  private link(text: string, url: string): HTMLElement { return h('a', { href: sanitizeURL(url), target: '_blank', rel: 'noopener noreferrer' }, text); }

  private row(c: Change): HTMLElement {
    const name = c.id === 'oil' && c.name === 'Brent oil' ? h('button', { class: 'go', title: 'See why oil moved', onClick: () => openAsset('oil') }, c.name) : /^\d+$/.test(c.id) ? h('button', { class: 'go', title: 'Open the graph', onClick: () => send('atlas:open-odds', c.id) }, c.name) : c.url ? this.link(c.name, c.url) : h('span', null, c.name);
    const from = /^(\d+)%$/.exec(c.before ?? '')?.[1], to = /^(\d+)%$/.exec(c.after)?.[1], moved = h('span', { class: 'moved-line', 'aria-hidden': 'true' });
    if (from && to) { const a = h('i', { class: 'span' }), z = h('i', { class: 'end' }); a.style.left = `${Math.min(+from, +to)}%`; a.style.width = `${Math.abs(+to - +from)}%`; z.style.left = `${to}%`; moved.append(a, z); }
    return h('li', { class: c.tone }, name, h('p', null, c.before ? h('span', null, c.before) : null, c.before ? h('i', { 'aria-label': 'to' }, '→') : null, h('b', null, c.after)), h('small', null, c.note), from && to ? moved : null);
  }

  /** How deadly it is, and how closely it's being watched. Each figure names who counted it. */
  private scale(c: Conflict): HTMLElement {
    const box = (value: string, what: string, who: string) => h('div', null, h('b', null, value), h('span', null, what), h('small', null, who));
    return h('div', { class: 'scale' },
      c.recorded ? box(f(c.recorded.deaths), 'deaths recorded', `UCDP, ${month(c.recorded.from)} to ${month(c.recorded.to)}`) : box('None', 'deaths recorded', 'UCDP, latest two months'),
      c.forecast ? box(`About ${f(c.forecast.deaths)}`, 'deaths a month forecast', `VIEWS, next three months. Last forecast: ${f(c.forecast.before)}`) : box('None', 'deaths forecast', 'VIEWS, next three months'),
      box(`${c.outlets} of ${c.of}`, 'outlets with a headline on it', 'Atlas, last three days'));
  }

  private render(): void {
    const p = this.page(), now = seconds(), top = this.el.scrollTop;
    const back = h('button', { class: 'back', onClick: () => send('atlas:open-conflicts', null) }, '‹ All conflicts');
    const close = h('button', { class: 'close', 'aria-label': 'Close this conflict', onClick: () => this.close() }, '×');
    if (!p) return replaceChildren(this.el, h('header', null, h('div', null, back, h('h2', null, 'Conflict')), close), h('p', { class: 'empty' }, 'The first figures are being collected. This takes a minute or two.'));
    const { s, c } = p, since = this.since(), all = changes(s, since, now), big = all.filter(matters), small = all.filter((x) => !matters(x));
    const words = this.from === 'visit' ? 'since you last looked' : this.from === 'day' ? 'in the last 24 hours' : 'in the last seven days';
    const pick = (from: From, label: string) => h('button', { 'aria-pressed': String(from === this.from), onClick: () => { this.from = from; this.render(); } }, label);
    const rolled = s.price ? undefined : assetNamed('oil')?.note;
    const fresh = s.headlines.filter((n) => new Date(n.published).getTime() / 1000 > since), older = s.headlines.filter((n) => !fresh.includes(n));
    const firsts = [...new Map([...fresh].reverse().map((n) => [n.outlet, n])).values()].reverse(), shown = (firsts.length ? firsts : older).slice(0, 6), rest = s.headlines.filter((n) => !shown.includes(n)).slice(0, 40);
    const report = (n: Headline) => h('li', null, h('span', { class: 'who' }, h('b', null, n.outlet), `${n.country}, ${n.control}`), h('span', null, this.link(n.title, n.url), h('small', null, timeAgo(new Date(n.published).getTime()))));
    const source = c ? `Odds: Polymarket. Recorded deaths: UCDP (CC BY 4.0), counted from reports, so the true number is usually higher. Forecasts: VIEWS.${c.price ? ` ${c.price.name}: Yahoo Finance.` : ''}${c.ships ? ' Ships: IMF PortWatch.' : ''}${c.attacks ? ' Attacks: UKMTO (Open Government Licence), through hormuz.data-tracking.net.' : ''}`
      : 'Odds: Polymarket. Oil: Yahoo Finance. Daily ships: hormuz.data-tracking.net (CC BY 4.0). Verified ships: UKMTO, through straits.live. Attacks: UKMTO (Open Government Licence), through hormuz.data-tracking.net.';

    replaceChildren(this.el,
      h('header', null, h('div', null, back, h('h2', null, p.name), h('p', null, s.generated_at ? `Updated ${timeAgo(new Date(s.generated_at).getTime())}` : 'Updating now')), close),
      h('button', { class: 'begin trace-it', onClick: () => send('atlas:start-briefing', p.id) }, h('span', null, h('b', null, 'Weigh it up yourself'), h('span', { class: 'names' }, 'Trace each claim to its sources, read both sides, then give your own percentage.')), h('span', { class: 'go' }, 'Open the evidence')),
      c ? this.scale(c) : '',
      h('div', { class: 'spans' }, this.visit.base ? pick('visit', 'Since you last looked') : null, pick('day', '24 hours'), pick('week', '7 days')),
      h('p', { class: 'answer' }, headline(all, words, doubted(s))),
      h('p', { class: 'dial-note' }, this.from === 'visit' && this.visit.base ? `You last looked on ${moment(this.visit.base)}.` : this.visit.base ? '' : 'Next time you open this page, it will compare with this visit.'),
      big.length ? h('ul', { class: 'since' }, ...big.map((x) => this.row(x))) : '',
      small.length ? h('p', { class: 'aside' }, `Little changed: ${small.map((x) => `${x.name} (${x.before && x.before === x.after ? x.after : x.before ? `${x.before} to ${x.after}` : x.after.toLowerCase()})`).join(', ')}.`) : '',
      rolled && big.some((x) => x.id === 'oil') ? h('p', { class: 'aside' }, 'Brent has just switched to a new monthly contract, which can move the quoted price by itself.') : '',
      s.findings.length ? h('article', null, h('h3', null, c ? 'Worth a closer look' : 'Where the sources disagree'), ...s.findings.map((x) => h('div', { class: 'finding' }, h('h4', null, x.title), h('p', null, x.text),
        x.links.length ? h('ul', null, ...x.links.map((l) => h('li', null, this.link(l.text, l.url), h('small', null, l.by)))) : null))) : '',
      h('article', null, h('h3', null, 'Everything on one timeline'), this.timeline.el,
        ...(s.notes ?? []).filter((n) => n.to > now - 30 * DAY).map((n) => h('div', { class: 'finding noted' }, h('h4', null, `${n.title}, ${moment(n.from, 'UTC')} UTC`), h('p', null, n.text), h('ul', null, h('li', null, this.link(n.by, n.url), h('small', null, 'Note drafted with AI from this article')))))),
      s.attacks.length ? h('article', null, h('h3', null, 'Latest attacks on ships'), h('ul', { class: 'attacks' }, ...s.attacks.slice(0, 4).map((a) => h('li', null, h('button', { class: 'go', onClick: () => send('atlas:fly-to', { lat: a.lat, lng: a.lon, alt: 0.35 }) }, `${a.ship}, ${a.place}`), h('p', null, a.text), h('small', null, `${moment(a.at, 'UTC')} UTC. ${a.id}`))))) : '',
      s.headlines.length ? h('article', null, h('h3', null, fresh.length ? `${fresh.length} ${fresh.length === 1 ? 'headline' : 'headlines'} ${words}` : 'Latest headlines'), h('ul', { class: 'reports' }, ...shown.map(report)), rest.length ? h('details', null, h('summary', null, `${rest.length} more`), h('ul', { class: 'reports' }, ...rest.map(report))) : null)
        : h('article', null, h('h3', null, 'Headlines'), h('p', { class: 'aside' }, 'Atlas hasn’t seen a headline about this fighting yet. Every outlet it reads is in English, so that doesn’t mean nobody is reporting it.')),
      h('footer', null, `Odds show what people are betting, not what will happen. Two things moving together doesn’t prove one caused the other. ${source} This isn’t financial advice.`));
    this.timeline.set(p.view, since);
    this.el.scrollTop = top;
  }
}
