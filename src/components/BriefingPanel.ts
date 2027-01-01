// ============================================================================
// Atlas Intel — The morning briefing: one story a screen, then your own view
// The evidence comes first. The betting odds stay hidden until you've given your
// own percentage, so they can't sway it. Both are kept, and Score compares them.
// ============================================================================

import { OddsGraph } from '@/components/OddsGraph';
import { Trace, type Claim, type Source } from '@/components/Trace';
import { briefing, storyFor, type Gauge, type Side, type Story } from '@/services/briefing';
import { keep } from '@/services/situations';
import { h, replaceChildren } from '@/utils/dom-utils';

const API = '/api/intel/guesses', DAY = 86400;
/** Where each outlet is, so the globe can show who is reporting a claim. */
const ISO: Record<string, string> = { 'United Kingdom': 'GBR', 'United States': 'USA', France: 'FRA', Germany: 'DEU', Qatar: 'QAT', China: 'CHN', 'Hong Kong': 'HKG', Russia: 'RUS', Ukraine: 'UKR', Iran: 'IRN', Israel: 'ISR', Turkey: 'TUR', India: 'IND', Pakistan: 'PAK', 'South Korea': 'KOR', Japan: 'JPN', Singapore: 'SGP', Australia: 'AUS', Spain: 'ESP', Nigeria: 'NGA', 'South Africa': 'ZAF', Uruguay: 'URY' };
interface View { mine: number; odds: number; at: number }

/** A small picture of a reading, over the time its label says. */
function sketch(d: NonNullable<Gauge['draw']>): HTMLElement {
  const box = h('span', { class: 'sketch', 'aria-hidden': 'true' }), p = d.points, W = 120, H = 30;
  if (p.length < 2) return box;
  const vs = p.map((x) => x[1]), hi = Math.max(...vs), lo = d.kind === 'bars' ? 0 : Math.min(...vs), y = (v: number) => H - 2 - ((v - lo) / (hi - lo || 1)) * (H - 4);
  const t0 = p[0][0], t1 = p[p.length - 1][0], x = (t: number) => ((t - t0) / (t1 - t0)) * W, each = W / p.length;
  box.innerHTML = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">${d.kind === 'line' ? `<path d="${p.map(([t, v], i) => `${i && t - p[i - 1][0] < 4 * 3600 ? 'L' : 'M'}${x(t).toFixed(1)} ${y(v).toFixed(1)}`).join('')}"/>` : p.map(([, v], i) => `<rect class="${i === p.length - 1 ? 'last' : ''}" x="${(i * each + 1).toFixed(1)}" y="${y(v).toFixed(1)}" width="${(each - 2).toFixed(1)}" height="${(H - y(v)).toFixed(1)}"/>`).join('')}</svg>`;
  return box;
}

export class BriefingPanel {
  readonly el = h('section', { class: 'brief briefing', 'aria-label': 'Morning briefing' });
  private stories: Story[] = [];
  private step = 0;
  private views = new Map<string, View>();
  private graph = new OddsGraph();
  private shown = false; // the odds, for the story on screen

  constructor(parent: HTMLElement) {
    parent.appendChild(this.el);
    window.addEventListener('keydown', (e) => {
      if (!this.isOpen || /^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName ?? '')) return;
      if (e.key === 'Escape') this.close();
      if (e.key === 'ArrowRight' && !e.defaultPrevented) this.go(this.step + 1);
      if (e.key === 'ArrowLeft' && !e.defaultPrevented) this.go(this.step - 1);
    });
  }

  get isOpen(): boolean { return this.el.classList.contains('open'); }
  close(): void {
    if (!this.isOpen) return;
    this.el.classList.remove('open');
    this.globe(null);
  }

  /** The stories are fixed when it starts, so nothing moves while you're reading. */
  open(only: string | null = null, at = 0): void {
    const one = only ? storyFor(only) : null;
    this.stories = one ? [one] : briefing();
    this.el.classList.remove('graphed');
    this.el.classList.add('open');
    void this.past();
    if (!this.stories.length) return replaceChildren(this.el, this.bar(), h('p', { class: 'empty' }, 'The briefing is still being put together. This takes a few minutes the first time.'));
    this.go(Math.min(at, this.stories.length - 1));
  }

  /** Any view you've given in the last day counts, so you're never asked the same thing twice in a morning. */
  private async past(): Promise<void> {
    const d = await fetch(API).then(async (r) => (await r.json()) as { open?: { market: string; mine: number; odds: number; at: number }[] }).catch(() => null), now = Date.now() / 1000;
    for (const g of d?.open ?? []) if (now - g.at < DAY) this.views.set(g.market, g);
    const s = this.stories[this.step];
    if (this.isOpen && s?.question && this.views.has(s.question.market) && !this.shown) this.deck(s);
  }

  private go(to: number): void {
    if (to < 0 || to > this.stories.length) return;
    this.step = to;
    this.shown = false;
    this.el.classList.remove('graphed');
    this.el.scrollTop = 0;
    this.el.classList.remove('fresh');
    void this.el.offsetWidth; // start the arrival again
    this.el.classList.add('fresh');
    if (to === this.stories.length) this.end(); else this.story(this.stories[to]);
  }

  private globe(s: Story | null, sources: Source[] = []): void {
    if (!s?.at) { window.dispatchEvent(new CustomEvent('atlas:story', { detail: null })); return; }
    const from = new Map<string, Set<string>>();
    for (const x of sources) if (x.kind === 'news' && x.where && ISO[x.where]) from.set(x.where, (from.get(x.where) ?? new Set()).add(x.by));
    window.dispatchEvent(new CustomEvent('atlas:story', { detail: { lat: s.at[0], lng: s.at[1], name: s.name, from: [...from].map(([name, outlets]) => ({ name, iso: ISO[name], outlets: [...outlets] })) } }));
  }

  private bar(): HTMLElement {
    const marks = this.stories.map((s, i) => h('button', { class: i < this.step ? 'done' : i === this.step ? 'now' : '', title: s.name, 'aria-label': `Story ${i + 1}, ${s.name}`, onClick: () => this.go(i) }, h('i', null), h('span', null, s.name)));
    return h('div', { class: 'bar' }, h('nav', { 'aria-label': 'Stories' }, ...marks), h('button', { class: 'skip', onClick: () => window.dispatchEvent(new CustomEvent('atlas:briefing-layout', { detail: { layout: 'new', at: Math.min(this.step, this.stories.length - 1), only: this.stories.length > 1 ? null : this.stories[0]?.id ?? null } })) }, 'New layout'), h('button', { class: 'close', 'aria-label': 'Close briefing', onClick: () => this.close() }, '×'));
  }

  // --- One story ------------------------------------------------------------------------------------------------

  private story(s: Story): void {
    const claims: Claim[] = [], claim = (id: string, el: HTMLElement, sources: Source[], about = '') => { claims.push({ id, el, sources, about }); return el; };
    const most = Math.max(...s.drivers.map((d) => d.outlets), 1);
    const dials = s.gauges.map((g) => claim(`g-${g.id}`, h('button', { class: `gauge${g.odd ? ' odd' : ''}` }, h('span', { class: 'what' }, g.name), h('b', null, g.value), g.draw ? sketch(g.draw) : null, h('small', null, g.note)), g.sources, g.about));
    const drivers = s.drivers.map((d) => {
      const fill = h('i', null);
      fill.style.width = `${(d.outlets / most) * 100}%`;
      return claim(`d-${d.id}`, h('button', { class: 'driver' }, h('span', { class: 'top' }, h('b', null, d.name), h('span', { class: 'reach' }, `${d.outlets} outlets${d.before !== null && d.before !== d.outlets ? `, ${d.before} the day before` : ''}`)), h('span', { class: 'fill' }, fill), h('span', { class: 'newest' }, `${d.newest} `, h('small', null, d.by))), d.sources);
    });
    const clash = s.clash ? claim('clash', h('button', { class: 'driver clash' }, h('span', { class: 'top' }, h('b', null, 'The sources disagree')), h('span', { class: 'newest' }, s.clash.finding.title)), s.clash.sources, s.clash.finding.text) : null;
    const side = (name: string, list: Side[], kind: string) => h('div', { class: `side ${kind}` }, h('h4', null, name), ...list.map((x, i) => claim(`${kind}-${i}`, h('button', null, x.text), x.sources)));
    const q = s.question, age = s.written ? Math.round((Date.now() / 1000 - s.written.written) / 3600) : 0;
    const cases = q && s.yes.length ? [h('h3', null, 'The best case for each side', h('small', { title: `From ${s.written!.read} headlines, ${age < 1 ? 'in the last hour' : `${age} ${age === 1 ? 'hour' : 'hours'} ago`}` }, 'by AI: facts checked against sources, reasoning its own')), h('div', { class: 'sides' }, side(q.yes, s.yes, 'yes'), side(q.no, s.no, 'no'))]
      : q ? [h('h3', null, 'The best case for each side'), h('p', { class: 'small' }, s.ai ? 'Not written yet. Atlas writes these a couple at a time, and needs at least eight headlines to draw on.' : 'This needs the free Ollama app running on the computer that runs Atlas.')] : [];
    const watch = s.watch.length ? [h('h3', null, 'What to watch next'), h('div', { class: 'watch' }, ...s.watch.map((x, i) => claim(`w-${i}`, h('button', null, x.text.replace(/\.$/, '')), x.sources)))] : [];

    const body = h('div', { class: 'body' }), trace = new Trace(body, (c) => this.globe(s, c.sources));
    body.append(h('div', { class: 'claims' }, h('h3', null, 'The last 24 hours'), h('div', { class: 'gauges' }, ...dials),
      ...(drivers.length ? [h('h3', null, 'What’s driving it', h('small', null, `${s.headlines} headlines from ${s.outlets} outlets in 24 hours`)), h('div', { class: 'drivers' }, ...drivers, ...(clash ? [clash] : []))] : []), ...cases, ...watch), trace.rail);
    replaceChildren(this.el, this.bar(), h('header', { class: 'lead' }, h('p', { class: 'of' }, this.stories.length > 1 ? `${this.step + 1} of ${this.stories.length}` : 'The evidence'), h('h2', null, s.name), h('p', { class: 'line' }, s.lead, s.by ? h('small', null, `${s.by}${s.when ? `, ${new Date(s.when * 1000).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' })} UTC` : ''}`) : null)), body, h('footer', { class: 'deck' }));
    trace.set(claims);
    const lead = claims.find((c) => c.id.startsWith('d-') && c.sources.length);
    if (lead) trace.pick(lead.id);
    this.deck(s);
    keep(s.id, { base: null, last: Date.now() / 1000 }); // the conflict page will compare with now
  }

  // --- Your view ------------------------------------------------------------------------------------------------

  private next(): HTMLElement { return h('button', { class: 'next', onClick: () => this.go(this.step + 1) }, this.step + 1 < this.stories.length ? `Next: ${this.stories[this.step + 1].name}` : 'Finish'); }

  private deck(s: Story): void {
    const deck = this.el.querySelector('.deck'), q = s.question;
    if (!deck) return;
    if (!q) return replaceChildren(deck as HTMLElement, h('p', { class: 'ask' }, 'Nobody is betting on this one, so there’s nothing to compare your view with.'), this.next());
    const given = this.views.get(q.market);
    if (given) return this.reveal(s, given.mine);
    const range = h('input', { type: 'range', min: '1', max: '99', value: '50', 'aria-label': `${q.ask} Your percentage` }) as HTMLInputElement, out = h('output', null, '?'), said = h('p', { class: 'small', role: 'status' }, 'The betting odds stay hidden until you’ve given yours.');
    const save = h('button', { class: 'lock-in', disabled: 'disabled' }, 'Lock it in') as HTMLButtonElement;
    range.addEventListener('input', () => { out.textContent = `${range.value}%`; range.style.setProperty('--at', `${((Number(range.value) - 1) / 98) * 100}%`); save.disabled = false; });
    save.addEventListener('click', () => void (async () => {
      save.disabled = range.disabled = true;
      said.textContent = 'Saving…';
      try {
        const r = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ market: q.market, mine: Number(range.value) }) }), d = (await r.json()) as View & { error?: string };
        if (!r.ok) throw new Error(d.error ?? 'It wasn’t saved. Try again in a minute.');
        this.views.set(q.market, d);
        this.reveal(s, d.mine);
      } catch (e) { said.textContent = e instanceof Error ? e.message : 'It wasn’t saved. Try again in a minute.'; save.disabled = range.disabled = false; }
    })());
    replaceChildren(deck as HTMLElement, h('div', { class: 'ask' }, h('b', null, q.ask), said), h('div', { class: 'slide' }, h('span', null, q.no), range, h('span', null, q.yes), out), save, h('button', { class: 'skip', onClick: () => this.reveal(s, null) }, 'Skip, show the odds'));
  }

  /** The odds, drawn large over the evidence, with your own number across them. */
  private reveal(s: Story, mine: number | null): void {
    const deck = this.el.querySelector<HTMLElement>('.deck'), body = this.el.querySelector<HTMLElement>('.body'), q = s.question!;
    if (!deck || !body) return;
    this.shown = true;
    const v = this.views.get(q.market), away = v ? Math.round(v.mine - v.odds) : 0;
    const says = !v || mine === null ? 'You skipped this one, so it won’t count towards your score.' : Math.abs(away) < 5 ? `You said ${v.mine}%, close to the ${Math.round(v.odds)}% people were betting.` : `You said ${v.mine}%. People betting said ${Math.round(v.odds)}%, so you think “${away > 0 ? q.yes.toLowerCase() : q.no.toLowerCase()}” is more likely than they do.`;
    const back = h('button', { class: 'skip', onClick: () => { const on = this.el.classList.toggle('graphed'); back.textContent = on ? 'Back to the evidence' : 'Show the odds'; } }, 'Back to the evidence');
    this.el.querySelector('.odds-view')?.remove();
    body.after(h('div', { class: 'odds-view' }, h('h3', null, q.ask), this.graph.el));
    this.el.classList.add('graphed');
    replaceChildren(deck, h('div', { class: 'ask' }, h('b', null, says), v ? h('p', { class: 'small' }, 'It’s saved in Score, and you’ll see who was closer once it’s settled.') : null), back, this.next());
    void this.graph.show('polymarket', q.market, v?.mine ?? null);
  }

  // --- The end --------------------------------------------------------------------------------------------------

  private end(): void {
    this.globe(null);
    this.el.classList.remove('graphed');
    const mine = this.stories.filter((s) => s.question && this.views.has(s.question.market));
    const row = (s: Story) => {
      const v = s.question && this.views.get(s.question.market), scale = h('span', { class: 'gap-line' });
      if (v) {
        const put = (kind: string, at: number) => { const i = h('i', { class: kind }); i.style.left = `${at}%`; return i; }, span = put('between', Math.min(v.mine, v.odds));
        span.style.width = `${Math.abs(v.mine - v.odds)}%`;
        scale.append(span, put('market', v.odds), put('you', v.mine));
      }
      return h('li', null, h('button', { onClick: () => window.dispatchEvent(new CustomEvent('atlas:open-situation', { detail: s.id })) }, h('b', null, s.name), h('span', null, s.lead)), v ? h('div', { class: 'views' }, h('p', null, s.question!.ask), scale, h('p', { class: 'small' }, h('b', { class: 'you' }, `You ${v.mine}%`), h('b', { class: 'market' }, `Betting ${Math.round(v.odds)}%`))) : h('p', { class: 'small' }, s.question ? 'You haven’t given a view on this' : 'No bets on this'));
    };
    replaceChildren(this.el, this.bar(), h('header', { class: 'lead' }, h('h2', null, 'That’s your briefing'), h('p', { class: 'line' }, mine.length ? `You’ve given your view on ${mine.length} of ${this.stories.length}. Where you and the betting are far apart is where it’s most worth asking why.` : 'You haven’t given a view on any of these yet. Go back to one and try it.')),
      h('ul', { class: 'ended' }, ...this.stories.map(row)),
      h('footer', { class: 'deck' }, h('p', { class: 'small' }, 'Betting odds and forecasts are often wrong. This isn’t financial advice.'), h('button', { class: 'skip', onClick: () => window.dispatchEvent(new CustomEvent('atlas:open-page', { detail: 'Score' })) }, 'Open Score'), h('button', { class: 'next', onClick: () => window.dispatchEvent(new CustomEvent('atlas:open-page', { detail: 'Brief' })) }, 'Everything else today')));
  }
}
