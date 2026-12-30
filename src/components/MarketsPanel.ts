// ============================================================================
// Atlas Intel — Markets: what moved, and the reason in one sentence
// ============================================================================

import { dataBridge } from '@/services/data-bridge';
import { assets, cost, openAsset, signed, spark, type Asset } from '@/services/why';
import { h, replaceChildren, timeAgo } from '@/utils/dom-utils';

export class MarketsPanel {
  readonly el = h('section', { class: 'brief markets', 'aria-label': 'Markets' });

  constructor(parent: HTMLElement) {
    parent.appendChild(this.el);
    dataBridge.on('why', () => { if (this.isOpen) this.render(); });
    window.addEventListener('keydown', (e) => { if (e.key === 'Escape') this.close(); });
  }

  get isOpen(): boolean { return this.el.classList.contains('open'); }
  close(): void { this.el.classList.remove('open'); }
  open(): void { this.render(); this.el.classList.add('open'); this.el.scrollTop = 0; }

  private render(): void {
    const all = assets(), at = dataBridge.getCached<{ moves?: { fetched: string } }>('why')?.moves?.fetched;
    const head = h('header', null, h('div', null, h('h2', null, 'What moved, and why'), h('p', null, 'Pick one to see the evidence and who it affects.')), h('button', { class: 'close', 'aria-label': 'Close markets', onClick: () => this.close() }, '×'));
    if (!all.length) return replaceChildren(this.el, head, h('p', { class: 'empty' }, 'Prices and headlines are loading. This takes a minute or two the first time.'));
    const moved = all.filter((a) => !a.quiet).sort((a, b) => Math.abs(b.week) - Math.abs(a.week)), still = all.filter((a) => a.quiet);
    replaceChildren(this.el, head, h('div', { class: 'moves' }, ...moved.map((a) => this.row(a))),
      ...(still.length ? [h('p', { class: 'still' }, 'Barely moved: ', ...still.flatMap((a, i) => [i ? ', ' : '', h('button', { class: 'go', onClick: () => openAsset(a.id) }, a.name)]))] : []),
      h('footer', null, `Checked ${at ? timeAgo(new Date(at).getTime()) : 'just now'}. A headline only counts as a reason if it says the price moved the way it really did and names a cause. If none does, Atlas says it doesn’t know. Prices: Yahoo Finance. This isn’t financial advice.`));
  }

  private row(a: Asset): HTMLElement {
    return h('button', { class: `move ${a.week >= 0 ? 'up' : 'down'}`, onClick: () => openAsset(a.id) },
      h('span', { class: 'name' }, h('b', null, a.name), h('small', null, cost(a))), spark(a.history), h('strong', null, `${signed(a.week)}%`), h('span', { class: 'answer' }, a.answer.replace(/^[^.]*?\d\.\d%[^.]*\. /, '')));
  }
}
