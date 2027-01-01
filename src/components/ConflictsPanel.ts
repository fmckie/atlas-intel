// ============================================================================
// Atlas Intel — Conflicts: the wars and stand-offs being followed now
// The list changes by itself. Each one says why it's here.
// ============================================================================

import { dataBridge } from '@/services/data-bridge';
import type { Line } from '@/services/since';
import { followed, waiting, type Followed } from '@/services/situations';
import { h, replaceChildren, timeAgo } from '@/utils/dom-utils';

const DAY = 86400;
const send = (name: string, detail: unknown) => { window.dispatchEvent(new CustomEvent(name, { detail })); };
const GROUPS: { name: string; note: string; holds: (f: Followed) => boolean }[] = [
  { name: 'In the news', note: 'Fighting there is in headlines from at least four outlets in three places.', holds: (f) => f.why.includes('news') },
  { name: 'Deadly, but barely in the headlines', note: 'Forecasters expect at least 100 deaths a month, and few of the outlets Atlas reads are covering it.', holds: (f) => f.why.includes('deadly') && !f.why.includes('news') },
  { name: 'People are betting on it', note: 'It isn’t in many headlines, but people are trading real money on what happens next.', holds: (f) => f.why.length === 1 && f.why[0] === 'bets' },
  { name: 'Gone quiet', note: 'None of these reasons holds any more. Each one leaves the list after two quiet weeks.', holds: (f) => !f.why.length },
];

/** Seven days of one bet, as a small line. The height is always 0% to 100%, so lines can be compared. */
function spark(line: Line, kind: string): HTMLElement {
  const now = Date.now() / 1000, from = now - 7 * DAY, seen = line.filter((p) => p[0] >= from), x = (t: number) => (((t - from) / (7 * DAY)) * 116 + 2).toFixed(1), y = (v: number) => (32 - (v / 100) * 28).toFixed(1);
  const box = h('span', { class: `spark ${kind}`, 'aria-hidden': 'true' }), last = seen[seen.length - 1];
  if (last) box.innerHTML = `<svg width="122" height="36"><path class="mid" d="M2 18H118"/><path d="${seen.map((p, i) => `${i ? 'L' : 'M'}${x(p[0])} ${y(p[1])}`).join('')}"/><circle cx="${x(Math.min(last[0], now))}" cy="${y(last[1])}" r="2.6"/></svg>`;
  return box;
}

export class ConflictsPanel {
  readonly el = h('section', { class: 'brief conflicts', 'aria-label': 'Conflicts' });

  constructor(parent: HTMLElement) {
    parent.appendChild(this.el);
    for (const feed of ['situations', 'conflicts']) dataBridge.on(feed, () => { if (this.isOpen) this.render(); });
    window.addEventListener('keydown', (e) => { if (e.key === 'Escape') this.close(); });
  }

  get isOpen(): boolean { return this.el.classList.contains('open'); }

  open(): void {
    this.el.classList.add('open', 'fresh');
    this.el.scrollTop = 0;
    this.render();
    send('atlas:conflicts', followed().flatMap((f) => (f.at ? [{ name: f.name, at: f.at, loud: f.why.includes('news') }] : [])));
  }

  close(): void {
    if (!this.isOpen) return;
    this.el.classList.remove('open', 'fresh');
    send('atlas:conflicts', null);
  }

  private row(f: Followed): HTMLElement {
    // Show the bet the sentence is about, or if that one has been settled, the newer one on the same question
    const w = waiting(f), groups = f.view.odds?.groups ?? [], bet = groups.find((g) => g.bets.some((x) => x.id === w.id)) ?? groups[0], b = bet?.bets.find((x) => !x.settled) ?? bet?.bets[0], newer = b && bet.bets.some((x) => x.settled && x.by === b.by), odds = b?.history[b.history.length - 1]?.[1], open = f.view.disputes.filter((d) => !d.to).length, c = f.c;
    const facts = c ? [`${c.outlets} of ${c.of} outlets`, ...(c.forecast && c.forecast.deaths >= 10 ? [`about ${c.forecast.deaths.toLocaleString('en-GB')} deaths a month forecast`] : [])] : ['Atlas’s most detailed page'];
    return h('li', null, h('button', { class: 'conflict', onClick: () => send('atlas:open-situation', f.id) },
      h('span', { class: 'what' }, h('b', null, f.name), f.fresh ? h('i', { class: 'tag' }, 'New') : null, open ? h('i', { class: 'tag amber' }, open === 1 ? 'Bet disputed' : `${open} bets disputed`) : null, h('span', null, w.top), h('small', null, `${facts.join(', ')}${w.count && !w.first ? `. ${w.count} ${w.count === 1 ? 'change' : 'changes'} since you last looked` : ''}`)),
      b && odds !== undefined ? h('span', { class: 'bet' }, spark(b.history, 'k-one'), h('b', null, `${Math.round(odds)}%`), h('small', null, b.by ? `${newer ? 'A newer bet: ' : ''}${b.label} to ${b.by}` : b.question)) : h('span', { class: 'bet none' }, h('small', null, 'No bets on this'))));
  }

  private render(): void {
    const all = followed(), top = this.el.scrollTop, at = dataBridge.getCached<{ generated_at: string }>('conflicts')?.generated_at;
    replaceChildren(this.el,
      h('header', null, h('div', null, h('h2', null, 'Conflicts'), h('p', null, at ? `${all.length} followed, updated ${timeAgo(new Date(at).getTime())}` : 'Collecting the first figures')), h('button', { class: 'close', 'aria-label': 'Close conflicts', onClick: () => this.close() }, '×')),
      h('p', { class: 'aside lead' }, 'This list changes by itself. A place joins when its fighting is widely reported, when forecasters expect it to be deadly, or when people bet heavily on it. It leaves after two quiet weeks.'),
      ...GROUPS.flatMap((g) => { const rows = all.filter(g.holds); return rows.length ? [h('article', null, h('h3', null, g.name), h('p', { class: 'aside' }, g.note), h('ul', { class: 'conflict-list' }, ...rows.map((f) => this.row(f))))] : []; }),
      h('footer', null, 'Headlines: 31 outlets, all in English. Forecasts: VIEWS, a research project at Uppsala University and PRIO. Odds: Polymarket, which show what people are betting, not what will happen. The small lines show the last seven days, from 0% at the bottom to 100% at the top.'));
    this.el.scrollTop = top;
  }
}
