// ============================================================================
// Atlas Intel — Live: news channels on air now, and street cameras
// ============================================================================

import { dataBridge } from '@/services/data-bridge';
import { h, replaceChildren } from '@/utils/dom-utils';
import { sanitizeURL } from '@/utils/sanitize';

interface Channel { id: string; name: string; country: string; control: string; video: string; title: string }
interface Camera { id: string; name: string; image: string; video: string | null }
const WALL = 6;

export class LivePage {
  readonly el = h('section', { class: 'brief live', 'aria-label': 'Live news and cameras' });
  private screen = h('div', { class: 'live-player' });
  private now = h('p', { class: 'now' });
  private channels = h('div', { class: 'channels' });
  private wall = h('div', { class: 'wall' });
  private playing: string | null = null;
  private city: 'london' | 'finland' = 'london';
  private timer = 0;

  constructor(parent: HTMLElement) {
    const pick = (city: 'london' | 'finland', label: string) => h('button', { 'aria-pressed': String(city === this.city), onClick: (e: Event) => { this.city = city; (e.currentTarget as HTMLElement).parentElement!.querySelectorAll('[aria-pressed]').forEach((b) => b.setAttribute('aria-pressed', String(b === e.currentTarget))); this.cameras(); } }, label);
    replaceChildren(this.el,
      h('header', null, h('div', null, h('h2', null, 'Live'), h('p', null, 'News channels on air now, and street cameras.')), h('button', { class: 'close', 'aria-label': 'Close live', onClick: () => this.close() }, '×')),
      h('article', null, this.screen, this.now, this.channels),
      h('article', null, h('h3', null, 'Street cameras'), h('div', { class: 'spans' }, pick('london', 'London'), pick('finland', 'Finland'), h('button', { onClick: () => this.cameras() }, 'Show six others')), this.wall),
      h('footer', null, 'Channels play from each broadcaster’s own YouTube stream. Cameras: Transport for London, a few minutes behind, and Fintraffic (CC BY 4.0), up to 15 minutes behind.'));
    parent.appendChild(this.el);
    dataBridge.on('cameras', () => { if (this.isOpen && !this.wall.childElementCount) this.cameras(); });
    window.addEventListener('keydown', (e) => { if (e.key === 'Escape') this.close(); });
  }

  get isOpen(): boolean { return this.el.classList.contains('open'); }

  open(): void {
    this.el.classList.add('open');
    this.el.scrollTop = 0;
    this.cameras();
    void this.tune();
    window.clearInterval(this.timer);
    this.timer = window.setInterval(() => this.wall.querySelectorAll('img').forEach((i) => { i.src = `${i.src.split('?')[0]}?t=${Date.now()}`; }), 60_000);
  }

  close(): void {
    if (!this.isOpen) return;
    this.el.classList.remove('open');
    window.clearInterval(this.timer);
    replaceChildren(this.screen); // stops the sound and the download
    this.playing = null;
  }

  private async tune(): Promise<void> {
    replaceChildren(this.now, 'Finding channels that are on air…');
    let all: Channel[] = [];
    try {
      const r = await fetch('/api/intel/tv');
      if (r.ok) all = (await r.json()).channels;
    } catch { /* handled below */ }
    if (!this.isOpen) return;
    if (!all.length) return replaceChildren(this.now, 'No channel could be reached. Check your connection, then open this page again.');
    replaceChildren(this.channels, ...all.map((c) => h('button', { 'data-id': c.id, onClick: () => this.play(c) }, h('b', null, c.name), h('small', null, `${c.country}, ${c.control}`))));
    this.play(all.find((c) => c.id === this.playing) ?? all[0]);
  }

  private play(c: Channel): void {
    this.playing = c.id;
    this.channels.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String((b as HTMLElement).dataset.id === c.id)));
    // Browsers only let a video start by itself without sound
    replaceChildren(this.screen, h('iframe', { src: `https://www.youtube-nocookie.com/embed/${encodeURIComponent(c.video)}?autoplay=1&mute=1&rel=0`, title: `${c.name}, live`, allow: 'autoplay; encrypted-media; picture-in-picture', allowfullscreen: '', referrerpolicy: 'strict-origin-when-cross-origin' }));
    replaceChildren(this.now, h('b', null, c.name), ` ${c.title}. Starts without sound, so turn it on in the player.`);
  }

  private cameras(): void {
    const all = [...(dataBridge.getCached<Record<string, { rows: Camera[] }>>('cameras')?.[this.city]?.rows ?? [])];
    if (!all.length) return replaceChildren(this.wall, h('p', { class: 'empty' }, 'The cameras are loading.'));
    const some = Array.from({ length: Math.min(WALL, all.length) }, () => all.splice(Math.floor(Math.random() * all.length), 1)[0]);
    replaceChildren(this.wall, ...some.map((c) => {
      const picture = h('img', { src: `${sanitizeURL(c.image)}?t=${Date.now()}`, alt: `View from ${c.name}`, loading: 'lazy' });
      const tile = h('button', { title: 'Fly there', onClick: () => { window.dispatchEvent(new CustomEvent('atlas:open-marker', { detail: `camera-${c.id}` })); } }, picture, h('span', null, c.name));
      picture.addEventListener('error', () => tile.remove());
      return tile;
    }));
  }
}
