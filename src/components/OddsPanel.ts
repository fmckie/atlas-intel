// ============================================================================
// Atlas Intel — Odds: every betting question Atlas follows, on one large graph
// ============================================================================

import { OddsGraph } from '@/components/OddsGraph';
import { h, replaceChildren } from '@/utils/dom-utils';

interface Question { source: string; id: string; ask: string; group: string; url: string; chance: number | null; traded: number; ends: number }

export class OddsPanel {
  readonly el = h('section', { class: 'brief odds-page', 'aria-label': 'Odds' });
  private graph = new OddsGraph();
  private title = h('h3', null, '');
  private list = h('div', { class: 'questions' });
  private find = h('input', { type: 'search', placeholder: 'Find a question', 'aria-label': 'Find a question' }) as HTMLInputElement;
  private all: Question[] = [];
  private chosen: Question | null = null;

  constructor(parent: HTMLElement) {
    this.el.append(h('header', null, h('div', null, h('h2', null, 'Odds'), h('p', null, 'The chance people with money at stake give each of these. They’re often wrong.')), h('button', { class: 'close', 'aria-label': 'Close odds', onClick: () => this.close() }, '×')),
      h('div', { class: 'odds-split' }, h('div', { class: 'pick' }, this.find, this.list), h('div', { class: 'drawn' }, this.title, this.graph.el)),
      h('footer', null, 'Past prices: Polymarket and Kalshi, drawn by Atlas. Kalshi has no bets on wars. This isn’t financial advice.'));
    parent.appendChild(this.el);
    this.find.addEventListener('input', () => this.fill());
    window.addEventListener('keydown', (e) => { if (e.key === 'Escape') this.close(); });
  }

  get isOpen(): boolean { return this.el.classList.contains('open'); }
  close(): void { this.el.classList.remove('open'); }

  open(id?: string): void {
    this.el.classList.add('open');
    void (async () => {
      const d = await fetch('/api/intel/odds').then(async (r) => (await r.json()) as { questions: Question[] }).catch(() => null);
      if (d) this.all = d.questions;
      if (!this.all.length) return replaceChildren(this.list, h('p', { class: 'empty' }, 'No odds yet. They arrive a few minutes after Atlas first starts.'));
      this.fill();
      const q = this.all.find((x) => x.id === id) ?? this.chosen ?? this.all[0];
      this.pick(q);
    })();
  }

  private pick(q: Question): void {
    this.chosen = q;
    this.title.textContent = q.ask;
    this.list.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.id === q.id)));
    this.graph.onLoad = (now) => { q.chance = now; const b = this.list.querySelector<HTMLElement>(`[data-id="${CSS.escape(q.id)}"]`); if (b) { b.querySelector('b')!.textContent = `${Math.round(now)}%`; b.querySelector('i')!.style.width = `${now}%`; } }; // the graph has the latest price
    void this.graph.show(q.source, q.id);
  }

  private fill(): void {
    const words = this.find.value.toLowerCase().split(/\s+/).filter(Boolean), groups = new Map<string, Question[]>();
    for (const q of this.all) if (words.every((w) => `${q.ask} ${q.group}`.toLowerCase().includes(w))) groups.set(q.group, [...(groups.get(q.group) ?? []), q]);
    const last = (n: string) => (n === 'Elsewhere in the world' ? 1 : 0), order = [...groups].sort((a, b) => last(a[0]) - last(b[0]));
    replaceChildren(this.list, ...(order.length ? order.flatMap(([name, list]) => [h('h4', null, name), ...list.map((q) => {
      const fill = h('i', null), b = h('button', { 'data-id': q.id, 'aria-pressed': String(q.id === this.chosen?.id), onClick: () => this.pick(q) }, h('span', null, q.ask), h('b', null, q.chance === null ? '' : `${Math.round(q.chance)}%`), fill);
      fill.style.width = `${q.chance ?? 0}%`;
      return b;
    })]) : [h('p', { class: 'small' }, 'No question matches that.')]));
  }
}
