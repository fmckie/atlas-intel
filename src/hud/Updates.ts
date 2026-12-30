// ============================================================================
// Atlas Intel — The loader: what is arriving now, what is waiting, what failed
// ============================================================================

import { live, type Job } from '@/services/live-updates';
import { h, replaceChildren, timeAgo } from '@/utils/dom-utils';

const BIG = 6; // this many feeds at once is a first load worth showing in full
const busy = (j: Job) => j.state === 'loading' || j.state === 'waiting';
const lower = (s: string) => (/^[A-Z][a-z]/.test(s) ? s[0].toLowerCase() + s.slice(1) : s);

export class Updates {
  readonly el: HTMLElement;
  readonly line = h('div', { class: 'load-line', 'aria-hidden': 'true' }, h('i', null));
  private button = h('button', { class: 'health', 'aria-expanded': 'false', onClick: () => { this.auto = false; this.toggle(!this.isOpen); } });
  private list = h('div', { class: 'updates-list' });
  private batch = new Set<string>();
  private auto = false; // opened by itself, so it closes by itself

  constructor() {
    this.el = h('div', { class: 'updates' }, this.button, this.list);
    document.addEventListener('pointerdown', (e) => { if (!this.el.contains(e.target as Node)) this.toggle(false); });
    window.addEventListener('keydown', (e) => { if (e.key === 'Escape') this.toggle(false); });
    live.on(() => this.render());
    setInterval(() => { if (this.isOpen) this.render(); }, 5000);
    this.render();
  }

  private get isOpen(): boolean { return this.el.classList.contains('open'); }
  private toggle(on: boolean): void { this.el.classList.toggle('open', on); this.button.setAttribute('aria-expanded', String(on)); if (on) this.render(); }

  private render(): void {
    const now = live.jobs.filter(busy), failed = live.jobs.filter((j) => j.state === 'failed'), linked = live.link === 'live';
    if (!now.length) {
      if (this.batch.size && this.auto) window.setTimeout(() => { if (this.auto) this.toggle(false); }, 2500);
      this.batch.clear();
    }
    now.forEach((j) => this.batch.add(j.id));
    const done = this.batch.size - now.length, big = this.batch.size >= BIG;
    if (linked && big && !this.auto && done === 0 && !this.isOpen && window.innerWidth > 900) { this.auto = true; this.toggle(true); }

    // A feed with several sources counts for the part of it that is here
    const part = now.reduce((a, j) => a + (j.total ? j.done / j.total : 0), 0), share = this.batch.size ? (done + part) / this.batch.size : 1;
    this.line.classList.toggle('on', linked && now.length > 0);
    (this.line.firstElementChild as HTMLElement).style.transform = `scaleX(${linked && now.length ? Math.max(share, 0.02).toFixed(3) : 1})`;

    this.button.classList.toggle('partial', live.link === 'lost' || live.link === 'no-updates' || (linked && !now.length && failed.length > 0));
    this.button.textContent = live.link === 'connecting' ? 'Connecting' : live.link === 'lost' ? 'Atlas has stopped' : live.link === 'no-updates' ? 'Updates are off'
      : big && now.length ? `Loading ${done} of ${this.batch.size}` : now.length ? `Updating ${lower(now.find((j) => j.state === 'loading')?.name ?? now[0].name)}` : failed.length ? `${failed.length} feed${failed.length === 1 ? '' : 's'} failed` : 'Up to date';
    if (this.isOpen) this.fill();
  }

  private fill(): void {
    if (live.link === 'lost') return replaceChildren(this.list, h('p', null, 'This page can’t reach Atlas, so what you see is the last data it had. Start it again in Terminal, from the Atlas folder:'), h('code', null, 'bash scripts/dev.sh'));
    if (live.link !== 'live') return replaceChildren(this.list, h('p', null, live.link === 'connecting' ? 'Connecting to Atlas.' : 'Feeds aren’t updating by themselves. Stop Atlas and start it again in Terminal, from the Atlas folder:'), live.link === 'connecting' ? '' : h('code', null, 'bash scripts/dev.sh'));
    replaceChildren(this.list, ...live.jobs.map((j) => this.row(j)), h('p', null, 'Each source is checked as often as it allows, from every five minutes to once a week.'));
  }

  private row(j: Job): HTMLElement {
    const age = j.at ? timeAgo(j.at * 1000) : null;
    const text = j.state === 'loading' ? (j.total > 1 ? `${j.done} of ${j.total}` : 'Loading') : j.state === 'waiting' ? 'Waiting' : j.state === 'failed' ? (age ? `Failed, showing ${age}` : 'Failed') : age ?? '';
    const bar = h('i', { class: j.total > 1 ? 'part' : '' });
    if (j.total > 1) bar.style.transform = `scaleX(${Math.max(j.done / j.total, 0.03).toFixed(3)})`;
    return h('div', { class: `update ${j.state}`, title: j.note ?? '' }, h('span', null, j.name), h('b', null, text), j.state === 'loading' ? bar : null);
  }
}
