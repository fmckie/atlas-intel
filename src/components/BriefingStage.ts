// ============================================================================
// Atlas Intel — The morning briefing, one idea at a time
// Each story has four steps: what happened, what's driving it, both sides, and
// your own call. The globe carries the story beside it. It closes in on the
// place, then lights each country in the order its press reported the claim
// you've picked. The full list of sources opens only when you ask for it.
// ============================================================================

import { Arc } from '@/components/Arc';
import type { MapContainer } from '@/components/MapContainer';
import { OddsGraph } from '@/components/OddsGraph';
import type { Source } from '@/components/Trace';
import type { Beams, End } from '@/hud/Beams';
import { briefing, storyFor, type Hero, type Story } from '@/services/briefing';
import { giveGuess, guessFor, loadGuesses } from '@/services/guesses';
import { keep } from '@/services/situations';
import { countryList, countryMiddle } from '@/utils/places';
import { h, replaceChildren } from '@/utils/dom-utils';
import { sanitizeURL } from '@/utils/sanitize';

type Step = 'what' | 'why' | 'sides' | 'call';
const NAMES: Record<Step, string> = { what: 'What happened', why: 'What’s driving it', sides: 'Both sides', call: 'Your call' };
/** Where each outlet is. */
const ISO: Record<string, string> = { 'United Kingdom': 'GBR', 'United States': 'USA', France: 'FRA', Germany: 'DEU', Qatar: 'QAT', China: 'CHN', 'Hong Kong': 'HKG', Russia: 'RUS', Ukraine: 'UKR', Iran: 'IRN', Israel: 'ISR', Turkey: 'TUR', India: 'IND', Pakistan: 'PAK', 'South Korea': 'KOR', Japan: 'JPN', Singapore: 'SGP', Australia: 'AUS', Spain: 'ESP', Nigeria: 'NGA', 'South Africa': 'ZAF', Uruguay: 'URY' };
/** Where each story is. Any other is found by its own name. */
const PLACES: Record<string, string[]> = { 'iran-hormuz': ['IRN'], ukraine: ['UKR'], gaza: ['PSE'], lebanon: ['LBN'], yemen: ['YEM'], cuba: ['CUB'], taiwan: ['TWN'], pakistan: ['PAK', 'AFG'], congo: ['COD'], 'congo-drc': ['COD'] };
const CYAN = '#8fe4ff', AMBER = '#ffb347', APART = 0.22; // seconds between one country lighting and the next
const clock = (t: number) => new Date(t * 1000).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' });
const stamp = (t: number) => (Date.now() / 1000 - t > 20 * 3600 ? new Date(t * 1000).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' }) : clock(t));
const button = (kind: string, text: string, go: () => void) => h('button', { class: kind, onClick: go }, text);

/** The biggest change, drawn across the page. The line draws itself once. */
function picture(hero: Hero): HTMLElement {
  const box = h('div', { class: `picture ${hero.tone}`, 'aria-hidden': 'true' }), p = hero.points, W = 600, H = 170;
  if (p.length < 2) return box;
  const vs = p.map((x) => x[1]), lo = hero.kind === 'line' ? Math.min(...vs) : 0, hi = hero.kind === 'odds' ? 100 : Math.max(...vs, 1), t0 = p[0][0], t1 = p[p.length - 1][0];
  const x = (t: number) => ((t - t0) / (t1 - t0)) * W, y = (v: number) => H - 6 - ((v - lo) / (hi - lo || 1)) * (H - 14);
  if (hero.kind === 'bars') {
    const each = W / p.length;
    box.innerHTML = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">${p.map(([, v], i) => `<rect class="${i === p.length - 1 ? 'last' : ''}" style="animation-delay:${i * 0.06}s" x="${(i * each + 2).toFixed(1)}" y="${y(v).toFixed(1)}" width="${(each - 4).toFixed(1)}" height="${(H - y(v)).toFixed(1)}"/>`).join('')}</svg>`;
  } else {
    const path = p.map(([t, v], i) => `${i && t - p[i - 1][0] < 5 * 3600 ? 'L' : 'M'}${x(t).toFixed(1)} ${y(v).toFixed(1)}`).join('');
    box.innerHTML = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none"><path class="half" d="M0 ${y((lo + hi) / 2).toFixed(1)}H${W}"/><path class="area" d="${path}L${W} ${H}L0 ${H}Z"/><path class="draws" pathLength="1" d="${path}"/></svg>`;
    const end = h('i', { class: 'end' });
    end.style.top = `${(y(vs[vs.length - 1]) / H) * 100}%`;
    box.append(end);
  }
  return h('div', { class: 'pictured' }, box, h('div', { class: 'axis' }, h('span', null, '24 hours ago'), h('span', null, 'Now')));
}

export class BriefingStage {
  readonly el = h('section', { class: 'brief stagey', 'aria-label': 'Morning briefing' });
  private stories: Story[] = [];
  private index = 0;
  private step: Step = 'what';
  private claim: HTMLElement | null = null;
  private arc: Arc | null = null;
  private graph = new OddsGraph();
  private asked = 0;

  constructor(parent: HTMLElement, private map: MapContainer, private beams: Beams) {
    parent.appendChild(this.el);
    window.addEventListener('keydown', (e) => {
      if (!this.isOpen || e.defaultPrevented || /^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName ?? '')) return;
      if (e.key === 'Escape') { if (!this.drawer(null)) this.close(); }
      if (e.key === 'ArrowRight') this.forward();
      if (e.key === 'ArrowLeft') this.back();
    });
  }

  get isOpen(): boolean { return this.el.classList.contains('open'); }

  /** The stories are fixed when it starts, so nothing moves while you're reading. */
  open(only: string | null = null, at = 0): void {
    const one = only ? storyFor(only) : null;
    this.stories = one ? [one] : briefing();
    this.el.classList.add('open');
    this.map.globe.quiet(true);
    if (!this.stories.length) return replaceChildren(this.el, this.head(null), h('div', { class: 'scene' }, h('p', { class: 'big' }, 'The briefing is still being put together. This takes a few minutes the first time.')));
    void loadGuesses();
    this.go(Math.min(at, this.stories.length - 1), 'what');
  }

  close(): void {
    if (!this.isOpen) return;
    this.el.classList.remove('open');
    this.light(null);
    this.map.globe.quiet(false);
    this.map.globe.setMarks([]);
  }

  // --- Moving through it ----------------------------------------------------------------------------------------

  private steps(s: Story): Step[] { return ['what', ...(s.drivers.length ? ['why' as Step] : []), ...(s.yes.length ? ['sides' as Step] : []), ...(s.question ? ['call' as Step] : [])]; }

  private go(index: number, step: Step): void {
    this.index = index;
    this.step = step;
    this.claim = null;
    if (index >= this.stories.length) return this.end();
    const s = this.stories[index], scene = h('div', { class: `scene on-${step}` });
    replaceChildren(this.el, this.head(s), scene, h('footer', { class: 'moves' }));
    this.moves(s);
    void this.place(s, step === 'what');
    ({ what: () => this.what(s, scene), why: () => this.why(s, scene), sides: () => this.sides(s, scene), call: () => this.call(s, scene) })[step]();
    if (step === 'what') keep(s.id, { base: null, last: Date.now() / 1000 }); // the conflict page will compare with now
  }

  private forward(): void {
    const s = this.stories[this.index];
    if (!s) return;
    const all = this.steps(s), next = all[all.indexOf(this.step) + 1];
    if (next) this.go(this.index, next); else if (this.stories.length > 1 || this.index + 1 < this.stories.length) this.go(this.index + 1, 'what'); else this.close();
  }

  private back(): void {
    const s = this.stories[this.index], all = s ? this.steps(s) : [], before = all[all.indexOf(this.step) - 1];
    if (before) this.go(this.index, before);
    else if (this.index > 0) { const p = this.stories[this.index - 1], last = this.steps(p); this.go(this.index - 1, last[last.length - 1]); }
  }

  private head(s: Story | null): HTMLElement {
    const many = this.stories.length > 1, all = s ? this.steps(s) : [];
    return h('header', { class: 'top' },
      h('div', { class: 'row' }, h('h2', null, s?.name ?? 'Morning briefing'), many ? h('nav', { class: 'dots', 'aria-label': 'Stories' }, ...this.stories.map((x, i) => h('button', { class: i < this.index ? 'done' : i === this.index ? 'now' : '', title: x.name, 'aria-label': `Story ${i + 1} of ${this.stories.length}, ${x.name}`, onClick: () => this.go(i, 'what') }, h('i', null)))) : null,
        h('button', { class: 'quiet', onClick: () => window.dispatchEvent(new CustomEvent('atlas:briefing-layout', { detail: { layout: 'old', at: this.index, only: many ? null : s?.id ?? null } })) }, 'Old layout'), h('button', { class: 'close', 'aria-label': 'Close briefing', onClick: () => this.close() }, '×')),
      s ? h('nav', { class: 'steps', 'aria-label': 'Steps' }, ...all.map((x) => h('button', { 'aria-current': x === this.step ? 'step' : false, onClick: () => this.go(this.index, x) }, NAMES[x]))) : null);
  }

  /** The row at the bottom. `main` replaces the usual way on, for example while you're giving your own number. */
  private moves(s: Story, main: HTMLElement | null = null, side: HTMLElement | null = null): void {
    const all = this.steps(s), next = all[all.indexOf(this.step) + 1], first = this.index === 0 && this.step === 'what', more = this.stories[this.index + 1];
    replaceChildren(this.el.querySelector<HTMLElement>('.moves')!, first ? h('span', null) : button('quiet', 'Back', () => this.back()), h('span', { class: 'gap' }), ...(side ? [side] : []),
      main ?? button('go-on', next ? NAMES[next] : more ? 'Next story' : this.stories.length > 1 ? 'Finish' : 'Done', () => this.forward()));
  }

  // --- The globe ------------------------------------------------------------------------------------------------

  private async subject(s: Story): Promise<string[]> { return PLACES[s.id] ?? (await countryList()).filter((c) => c.name === s.name).map((c) => c.iso); }

  /** Close in on the place for what happened, and pull back to see who's reporting it. */
  private async place(s: Story, near: boolean): Promise<void> {
    const ask = ++this.asked, isos = await this.subject(s), middle = isos[0] ? await countryMiddle(isos[0]) : null, at = middle ?? (s.at ? { lat: s.at[0], lng: s.at[1] } : null);
    if (ask !== this.asked || !this.isOpen) return;
    this.map.globe.setMarks([]);
    this.map.globe.light(isos.map((iso) => ({ iso, color: AMBER, delay: 0.35 })));
    this.beams.set(null);
    if (at) void this.map.flyTo(near ? { ...at, alt: 1.05 } : { lat: at.lat * 0.75, lng: at.lng, alt: this.map.globe.fitAltitude() });
  }

  /** Light the countries behind a claim, in the order they reported it, and run a line to each. */
  private light(el: HTMLElement | null, s?: Story, sources: Source[] = []): void {
    this.claim?.setAttribute('aria-pressed', 'false');
    this.claim = el;
    el?.setAttribute('aria-pressed', 'true');
    const ask = ++this.asked;
    if (!el || !s) { this.beams.set(null); this.map.globe.light([]); return; }
    void (async () => {
      const firsts = new Map<string, { at: number; outlets: Set<string> }>();
      for (const x of [...sources].sort((a, b) => (a.at ?? 0) - (b.at ?? 0))) if (x.kind === 'news' && x.where && x.at) { const c = firsts.get(x.where) ?? { at: x.at, outlets: new Set<string>() }; c.outlets.add(x.by); firsts.set(x.where, c); }
      const subject = await this.subject(s), home = subject[0] ? await countryMiddle(subject[0]) : null, rows = (await Promise.all([...firsts].map(async ([name, c]) => ({ name, c, at: ISO[name] ? await countryMiddle(ISO[name]) : null })))).filter((r) => r.at);
      if (ask !== this.asked || !this.isOpen) return;
      const settle = 0.5;
      this.map.globe.light([...subject.map((iso) => ({ iso, color: AMBER, delay: 0 })), ...rows.map((r, i) => ({ iso: ISO[r.name], color: CYAN, delay: settle + i * APART }))].filter((x, i, a) => a.findIndex((y) => y.iso === x.iso) === i));
      this.beams.set(el, rows.map((r, i): End => ({ ...r.at!, name: r.c.outlets.size > 1 ? `${r.name}, ${r.c.outlets.size} outlets` : [...r.c.outlets][0], note: stamp(r.c.at), delay: settle + i * APART })));
      if (home) void this.map.flyTo({ lat: home.lat * 0.75, lng: home.lng, alt: this.map.globe.fitAltitude() });
    })();
  }

  // --- The four steps -------------------------------------------------------------------------------------------

  private what(s: Story, scene: HTMLElement): void {
    const head = s.url ? h('a', { href: sanitizeURL(s.url), target: '_blank', rel: 'noopener noreferrer' }, s.lead) : h('span', null, s.lead), o = s.hero;
    const rest = s.gauges.filter((g) => !(o && (g.id === 'price' && o.kind === 'line' || g.id === 'news' && o.kind === 'bars'))).slice(0, 3);
    scene.append(h('div', { class: 'lede' }, h('h3', { class: 'huge' }, head), h('p', { class: 'meta' }, [s.by, s.when ? `${clock(s.when)} UTC` : ''].filter(Boolean).join(', '))),
      ...(o ? [h('div', { class: `hero ${o.tone}` }, h('div', { class: 'figure' }, h('b', null, o.value), h('p', null, h('span', null, o.says), o.was ? h('small', null, o.was) : null)), picture(o))] : []),
      h('div', { class: 'also' }, ...rest.map((g) => h('button', { class: g.odd ? 'odd' : '', title: 'See where this comes from', onClick: () => this.drawer({ title: g.name, about: g.about, sources: g.sources }) }, h('b', null, g.value), h('span', null, g.name), h('small', null, g.note)))));
  }

  private why(s: Story, scene: HTMLElement): void {
    const most = Math.max(...s.drivers.map((d) => d.outlets)), list = h('div', { class: 'drives' });
    const open = (el: HTMLElement, d: { name: string; sources: Source[] }) => { list.querySelectorAll('.drive').forEach((x) => x.classList.toggle('open', x === el.parentElement)); this.light(el, s, d.sources); };
    const rows = s.drivers.map((d) => {
      const fill = h('i', null), first = d.sources[0], b = h('button', { class: 'pick', 'aria-pressed': 'false' }, h('span', { class: 'name' }, d.name), h('span', { class: 'n' }, `${d.outlets} outlets`), h('span', { class: 'bar' }, fill));
      fill.style.width = `${(d.outlets / most) * 100}%`;
      const row = h('div', { class: 'drive' }, b, h('div', { class: 'more' }, h('p', { class: 'says' }, d.newest), h('p', { class: 'meta' }, `${d.by}${d.when ? `, ${clock(d.when)}` : ''}. ${first?.at ? `${first.by} was first (${stamp(first.at)} UTC).` : ''}`, button('link', `See all ${d.sources.length} in order`, () => this.drawer({ title: d.name, about: 'Each outlet’s first headline on this in the last 24 hours, in the order they came out. That shows who was first, not what caused what.', sources: d.sources })))));
      b.addEventListener('click', () => open(b, d));
      return { b, d, row };
    });
    list.append(...rows.map((r) => r.row));
    if (s.clash) { const c = s.clash, b = h('button', { class: 'pick clash' }, h('span', { class: 'name' }, 'The sources disagree'), h('span', { class: 'sub' }, c.finding.title)); b.addEventListener('click', () => this.drawer({ title: c.finding.title, about: c.finding.text, sources: c.sources })); list.append(h('div', { class: 'drive' }, b)); }
    scene.append(h('p', { class: 'meta' }, 'What outlets are reporting, starting with what’s busiest now'), list);
    requestAnimationFrame(() => { if (rows[0]?.b.isConnected) open(rows[0].b, rows[0].d); });
  }

  private sides(s: Story, scene: HTMLElement): void {
    const q = s.question!, side = (name: string, list: Story['yes'], kind: string) => h('div', { class: `case ${kind}` }, h('h4', null, name), ...list.map((x) => {
      const b = h('button', { class: 'pick', 'aria-pressed': 'false' }, x.text);
      b.addEventListener('click', () => { if (this.claim === b) this.drawer({ title: x.text, about: '', sources: x.sources }); else this.light(b, s, x.sources); });
      return b;
    }));
    scene.append(h('h3', { class: 'asks' }, q.ask), side(q.yes, s.yes, 'yes'), side(q.no, s.no, 'no'), h('p', { class: 'meta' }, 'Written by AI. The facts are checked against their sources, but the reasoning is its own. Choose a point to see who reported it, and again to read them.'));
  }

  private call(s: Story, scene: HTMLElement): void {
    const q = s.question!, given = guessFor(q.market), arc = this.arc = new Arc(q.ask, q.no, q.yes), says = h('div', { class: 'verdict' }, h('p', { class: 'meta' }, 'The betting odds stay hidden until you’ve given yours.'));
    scene.append(h('h3', { class: 'huge' }, q.ask), arc.el, says);
    if (given) return this.reveal(s, says, given.mine, given.odds, true);
    const lock = h('button', { class: 'go-on', disabled: 'disabled' }, 'Set your number first') as HTMLButtonElement;
    arc.onSet = (v) => { lock.disabled = false; lock.textContent = `Lock in ${v}%`; };
    lock.addEventListener('click', () => void (async () => {
      const mine = arc.value!;
      lock.disabled = true;
      lock.textContent = 'Saving…';
      try { const g = await giveGuess(q.market, mine); if (this.arc === arc) this.reveal(s, says, g.mine, g.odds); } catch (e) { replaceChildren(says, h('p', { class: 'meta', role: 'alert' }, e instanceof Error ? e.message : 'It wasn’t saved. Try again in a minute.')); lock.disabled = false; lock.textContent = `Lock in ${mine}%`; }
    })());
    this.moves(s, lock, button('quiet', 'Skip, show the odds', () => void (async () => {
      const d = await fetch(`/api/intel/odds/polymarket/${q.market}`).then(async (r) => (await r.json()) as { line?: [number, number][] }).catch(() => null), last = d?.line?.[d.line.length - 1]?.[1];
      if (last === undefined) return replaceChildren(says, h('p', { class: 'meta', role: 'alert' }, 'The betting site didn’t answer. Try again in a minute.'));
      if (this.arc === arc) this.reveal(s, says, null, last);
    })()));
    requestAnimationFrame(() => arc.el.focus({ preventScroll: true }));
  }

  private reveal(s: Story, says: HTMLElement, mine: number | null, odds: number, quick = false): void {
    const q = s.question!, away = mine === null ? 0 : Math.round(mine - odds);
    this.arc!.reveal(mine, odds, quick);
    // The model picks these, but its own summaries misread headlines, so the headlines speak for themselves
    const still = [...new Map(s.watch.flatMap((w) => w.sources.slice(-1)).map((x) => [x.url, x])).values()].slice(0, 2);
    replaceChildren(says,
      h('p', { class: 'line' }, mine === null ? 'You skipped this one, so it won’t count towards your score.' : Math.abs(away) < 5 ? 'You and the people betting agree.' : `You think “${(away > 0 ? q.yes : q.no).toLowerCase()}” is ${Math.abs(away)} points more likely than they do.`),
      ...(still.length ? [h('p', { class: 'meta' }, 'Worth following, in the outlets’ own words:'), h('ul', null, ...still.map((x) => h('li', null, h('a', { href: sanitizeURL(x.url ?? ''), target: '_blank', rel: 'noopener noreferrer' }, x.text), h('small', null, x.by))))] : []));
    this.moves(s, null, button('quiet', 'How the odds moved', () => this.odds(s, mine)));
  }

  /** The full graph, in place of the arc. */
  private odds(s: Story, mine: number | null): void {
    const scene = this.el.querySelector<HTMLElement>('.scene')!;
    scene.className = 'scene on-graph';
    replaceChildren(scene, h('h3', { class: 'asks' }, s.question!.ask), this.graph.el);
    void this.graph.show('polymarket', s.question!.market, mine);
    this.moves(s, null, button('quiet', 'Back to your call', () => this.go(this.index, 'call')));
  }

  // --- Sources --------------------------------------------------------------------------------------------------

  /** Slides over the page with every source in order. Pass nothing to close it, which says whether one was open. */
  private drawer(d: { title: string; about: string; sources: Source[] } | null): boolean {
    const was = this.el.querySelector('.drawer');
    was?.remove();
    if (!d) return !!was;
    const order = [...d.sources].sort((a, b) => (a.at ?? 0) - (b.at ?? 0)), close = button('quiet', 'Back to the story', () => this.drawer(null));
    this.el.append(h('aside', { class: 'drawer', 'aria-label': 'Sources' }, h('header', null, h('h3', null, d.title), close), d.about ? h('p', { class: 'meta' }, d.about) : null,
      h('ol', null, ...order.map((x) => { const safe = x.url ? sanitizeURL(x.url) : ''; return h('li', { class: x.kind }, h('time', null, x.at ? stamp(x.at) : ''), h('div', null, safe ? h('a', { href: safe, target: '_blank', rel: 'noopener noreferrer' }, x.text) : h('span', null, x.text), h('p', { class: 'meta' }, [x.by, x.where].filter(Boolean).join(', '), x.note ? h('em', null, x.note) : null))); })), h('p', { class: 'meta' }, 'Times are UTC.')));
    close.focus({ preventScroll: true });
    return true;
  }

  // --- The end --------------------------------------------------------------------------------------------------

  private end(): void {
    this.light(null);
    this.map.globe.setMarks([]);
    void this.map.flyTo({ lat: 22, lng: 40, alt: this.map.globe.fitAltitude() });
    const mine = this.stories.filter((s) => guessFor(s.question?.market));
    const rows = this.stories.map((s, i) => {
      const g = guessFor(s.question?.market), line = h('span', { class: 'apart', 'aria-hidden': 'true' });
      if (g) { const put = (kind: string, left: number, wide = 0) => { const x = h('i', { class: kind }); x.style.left = `${left}%`; if (wide) x.style.width = `${wide}%`; line.append(x); }; put('between', Math.min(g.mine, g.odds), Math.max(Math.abs(g.mine - g.odds), 0.5)); put('market', g.odds); put('you', g.mine); }
      return h('li', null, h('button', { onClick: () => this.go(i, s.question ? 'call' : 'what') }, h('b', null, s.name), h('span', null, g ? s.question!.ask : s.question ? 'You haven’t given a view on this' : s.lead)), ...(g ? [line, h('p', { class: 'meta' }, h('b', null, `You ${g.mine}%`), h('em', null, `Betting ${Math.round(g.odds)}%`))] : []));
    });
    replaceChildren(this.el, this.head(null), h('div', { class: 'scene on-end' }, h('h3', { class: 'huge' }, mine.length ? `You’ve given your view on ${mine.length} of ${this.stories.length}` : 'That’s your briefing'), h('ul', null, ...rows), h('p', { class: 'meta' }, 'Betting odds and forecasts are often wrong. This isn’t financial advice.')), h('footer', { class: 'moves' }));
    replaceChildren(this.el.querySelector<HTMLElement>('.moves')!, button('quiet', 'Back', () => { const i = this.stories.length - 1, all = this.steps(this.stories[i]); this.go(i, all[all.length - 1]); }), h('span', { class: 'gap' }), button('quiet', 'Open Score', () => window.dispatchEvent(new CustomEvent('atlas:open-page', { detail: 'Score' }))), button('go-on', 'Everything else today', () => window.dispatchEvent(new CustomEvent('atlas:open-page', { detail: 'Brief' }))));
  }
}
