// ============================================================================
// Atlas Intel — One search for everything: places, objects, satellites,
// countries, companies and pages
// ============================================================================

import type { MapMarker } from '@/types/index';
import { countryList } from '@/utils/places';
import { h, replaceChildren } from '@/utils/dom-utils';

export interface Found { name: string; note: string; go: () => void }
interface Place { name: string; where: string; kind: string; lat: number; lng: number; extent: [number, number, number, number] | null }
interface Actions { markers: () => MapMarker[]; satellites: (q: string) => MapMarker[]; pages: Found[]; open: (m: MapMarker) => void; country: (iso: string, name: string) => void; place: (p: { lat: number; lng: number; zoom: number }) => void }

const KIND: Partial<Record<MapMarker['kind'], string>> = { flight: 'Aircraft', vessel: 'Ship', port: 'Port', site: 'Company site', power: 'Power station', camera: 'Street camera', volcano: 'Volcano', earthquake: 'Earthquake', conflict: 'Conflict event', navy: 'US Navy', chokepoint: 'Shipping route', launch: 'Launch', satellite: 'Satellite', fire: 'Fire', displaced: 'People displaced', airspace: 'Airspace' };

/** A zoom that fits a place's own size, or a sensible one for its kind. */
function fit(p: Place): number {
  if (p.extent) {
    const [w, n, e, s] = p.extent, size = Math.max(Math.abs(n - s), Math.abs(e - w) * 0.6, 0.0006);
    return Math.min(Math.max(Math.log2(300 / size), 5), 17.4);
  }
  return ({ city: 12, town: 13, village: 14, country: 5, state: 6 } as Record<string, number>)[p.kind] ?? 16.6;
}

export class Search {
  readonly el: HTMLElement;
  private input = h('input', { type: 'search', placeholder: 'Search a place, ship, satellite or company', 'aria-label': 'Search', autocomplete: 'off', spellcheck: 'false' }) as HTMLInputElement;
  private list = h('div', { class: 'found', role: 'listbox' });
  private asked = 0;
  private timer = 0;
  private at = 0;

  constructor(private act: Actions) {
    this.el = h('div', { class: 'search', role: 'search' }, this.input, h('kbd', null, '/'), this.list);
    this.input.addEventListener('input', () => { window.clearTimeout(this.timer); this.near(); this.timer = window.setTimeout(() => void this.far(), 260); });
    this.input.addEventListener('focus', () => { if (this.input.value) this.el.classList.add('open'); });
    this.input.addEventListener('keydown', (e) => {
      const rows = [...this.list.querySelectorAll('button')];
      if (e.key === 'Escape') { e.stopPropagation(); this.close(); }
      else if (e.key === 'Enter') rows[this.at]?.click();
      else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); this.point((this.at + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % (rows.length || 1)); }
    });
    document.addEventListener('pointerdown', (e) => { if (!this.el.contains(e.target as Node)) this.el.classList.remove('open'); });
    window.addEventListener('keydown', (e) => {
      const typing = /^(INPUT|TEXTAREA)$/.test((document.activeElement?.tagName ?? ''));
      if ((e.key === '/' && !typing) || ((e.metaKey || e.ctrlKey) && e.key === 'k')) { e.preventDefault(); this.input.focus(); this.input.select(); }
    });
  }

  private close(): void { this.el.classList.remove('open'); this.input.value = ''; this.input.blur(); }

  private groups: Record<string, Found[]> = {};
  private waiting = false;

  /** Everything already on this computer. */
  private near(): void {
    const q = this.input.value.trim().toLowerCase();
    this.asked++;
    this.groups = {};
    this.waiting = q.length > 1;
    if (q.length < 2) { this.el.classList.toggle('open', false); return; }
    const starts = (s: string) => s.toLowerCase().startsWith(q);
    const marks = this.act.markers().filter((m) => m.label?.toLowerCase().includes(q)).sort((a, b) => Number(starts(b.label ?? '')) - Number(starts(a.label ?? ''))).slice(0, 6);
    const item = (m: MapMarker): Found => ({ name: m.label ?? '', note: KIND[m.kind] ?? '', go: () => this.act.open(m) });
    this.groups['Pages'] = this.act.pages.filter((p) => p.name.toLowerCase().includes(q)).slice(0, 4);
    this.groups['On the globe'] = marks.map(item);
    this.groups['Satellites'] = this.act.satellites(q).map(item);
    this.at = 0;
    this.render();
    const ask = this.asked;
    void countryList().then((all) => {
      if (ask !== this.asked) return;
      this.groups['Countries'] = all.filter((c) => c.name.toLowerCase().includes(q)).sort((a, b) => Number(starts(b.name)) - Number(starts(a.name))).slice(0, 3).map((c) => ({ name: c.name, note: 'Country file', go: () => this.act.country(c.iso, c.name) }));
      this.render();
    });
  }

  /** Places and companies, looked up online. */
  private async far(): Promise<void> {
    const q = this.input.value.trim(), ask = this.asked;
    if (q.length < 2) return;
    const get = async (url: string) => { try { const r = await fetch(url); return r.ok ? (await r.json()).results : []; } catch { return []; } };
    const [places, companies] = await Promise.all([get(`/api/intel/places?q=${encodeURIComponent(q)}`), get(`/api/intel/stock-search?q=${encodeURIComponent(q)}`)]);
    if (ask !== this.asked) return;
    this.waiting = false;
    this.groups['Places'] = (places as Place[]).slice(0, 5).map((p) => ({ name: p.name, note: p.where || p.kind, go: () => this.act.place({ lat: p.lat, lng: p.lng, zoom: fit(p) }) }));
    this.groups['Companies'] = (companies as { symbol: string; name: string; exchange: string | null }[]).slice(0, 3).map((c) => ({ name: c.name, note: [c.symbol, c.exchange].filter(Boolean).join(', '), go: () => window.dispatchEvent(new CustomEvent('atlas:stock-file', { detail: c })) }));
    this.render();
  }

  private render(): void {
    const order = ['Pages', 'Countries', 'Places', 'On the globe', 'Satellites', 'Companies'].filter((g) => this.groups[g]?.length), q = this.input.value.trim();
    this.el.classList.add('open');
    replaceChildren(this.list, ...order.flatMap((g) => [h('h3', null, g), ...this.groups[g].map((f) => h('button', { role: 'option', onClick: () => { this.close(); f.go(); } }, h('b', null, f.name), h('span', null, f.note)))]),
      ...(order.length ? [] : [h('p', null, this.waiting ? 'Searching…' : `Nothing found for “${q}”.`)]));
    this.point(Math.min(this.at, Math.max(this.list.querySelectorAll('button').length - 1, 0)));
  }

  private point(i: number): void {
    this.at = i;
    this.list.querySelectorAll('button').forEach((b, k) => { b.setAttribute('aria-selected', String(k === i)); if (k === i) b.scrollIntoView({ block: 'nearest' }); });
  }
}
