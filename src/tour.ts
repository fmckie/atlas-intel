// ============================================================================
// Atlas Intel — Walkthrough: from orbit to one price, one company, one country
// Every stop and caption is chosen from what is in the feeds right now.
// ============================================================================

import type { FeedsPanel } from '@/components/FeedsPanel';
import type { MapContainer } from '@/components/MapContainer';
import { fetchFlight } from '@/components/TargetFile';
import { dataBridge } from '@/services/data-bridge';
import { assets, type Asset } from '@/services/why';
import type { MapMarker, MarkerKind } from '@/types/index';
import { h, replaceChildren } from '@/utils/dom-utils';

export interface Stop { id: string; feed: string | null; title: string; text: string; hold: number; run: () => void }
interface Show { marker: (m: MapMarker) => void; brief: () => void; markets: (id: string) => void; company: (symbol: string, name: string) => void; country: (iso: string, name: string) => void; economy: () => void; close: () => void }
const num = (v: unknown) => (typeof v === 'number' ? v : 0);
const f = (v: number) => Math.round(v).toLocaleString('en-GB');
const count = (feed: string, part: string) => ((dataBridge.getCached<Record<string, { rows?: unknown[] }>>(feed)?.[part]?.rows ?? []).length);

export class Tour {
  readonly el = h('section', { class: 'tour-bar', 'aria-label': 'Walkthrough', 'aria-live': 'polite' });
  private run = 0;
  private skip: (() => void) | null = null;

  constructor(parent: HTMLElement, private map: MapContainer, private feeds: FeedsPanel, private show: Show) { parent.appendChild(this.el); }

  get running(): boolean { return this.run > 0; }

  /** Ends the walkthrough and leaves whatever is open where it is. */
  stop(): void {
    this.run = 0;
    this.skip?.();
    this.el.classList.remove('open');
    this.feeds.highlight(null);
    this.feeds.tourButton.textContent = 'Start walkthrough';
  }

  async plan(): Promise<Stop[]> {
    const by = new Map<MarkerKind, MapMarker[]>(), stops: Stop[] = [];
    this.map.getMarkers().forEach((m) => by.set(m.kind, [...(by.get(m.kind) ?? []), m]));
    const all = (k: MarkerKind) => by.get(k) ?? [];
    const visit = (feed: string, m: MapMarker | undefined, title: string, text: string, hold: number) => { if (m) stops.push({ id: m.kind, feed, title, text, hold, run: () => this.show.marker(m) }); };

    visit('satellites', this.map.globe.getSatellites().find('ISS (ZARYA)', 1)[0], 'The space station', `Atlas works out where ${f(count('sky', 'satellites'))} satellites are, second by second. This one has people on board.`, 8000);

    // An airliner in daylight whose route is known
    const planes = all('flight').filter((m) => m.data?.category === 'commercial' && num(m.data.alt) > 8500 && /^[A-Z]{3}\d/.test(String(m.data.callsign)) && this.map.globe.daylight(m) > 0.97).sort((a, b) => a.id.localeCompare(b.id));
    let plane: MapMarker | undefined;
    for (let i = 0; i < 14 && !plane && planes.length; i++) {
      const m = planes[Math.floor(((i + 0.5) * planes.length) / 14)], intel = await fetchFlight(m);
      if (intel?.route?.airline && /boeing|airbus/i.test(intel.aircraft?.manufacturer ?? '') && intel.path.length > 12) plane = m;
    }
    visit('flights', plane, 'A plane in the air', `One of ${f(all('flight').length)} on the globe. Click any of them for its route, height and the path it has flown.`, 8200);
    visit('cameras', all('camera').find((m) => /tower br/i.test(m.label ?? '')) ?? all('camera')[0], 'Down to the street', 'You can zoom in anywhere. This is a street camera, showing its latest clip.', 12500);

    const route = all('chokepoint').filter((m) => num(m.data?.ships_year_ago) > 0).sort((a, b) => num(a.data?.ships_week) / num(a.data?.ships_year_ago) - num(b.data?.ships_week) / num(b.data?.ships_year_ago))[0];
    const sure = route?.data?.verified as { day: number; below: number | null } | undefined;
    visit('chokepoints', route, String(route?.data?.name ?? ''), sure ? `At least ${f(sure.day)} ships a day, checked by the UK’s maritime agency${sure.below ? `. That’s about ${sure.below}% fewer than before the war` : ''}.` : `${f(num(route?.data?.ships_week))} ships a day, against ${f(num(route?.data?.ships_year_ago))} a year ago. Ships with their signal off aren’t counted.`, 8200);

    // The biggest move that someone has explained and that reaches companies
    const moved = [...assets()].sort((a, b) => Math.abs(b.week) - Math.abs(a.week)), pick: Asset | undefined = moved.find((a) => a.why.length && a.companies.length) ?? moved.find((a) => a.companies.length) ?? moved[0];
    if (pick) {
      stops.push({ id: 'markets', feed: null, title: 'What moved, and why', text: 'Lines run from the causes, through the price, to the companies that usually move with it.', hold: 9500, run: () => this.show.markets(pick.id) });
      const firm = pick.companies[0], seller = pick.sellers.find((x) => x.iso);
      if (firm) stops.push({ id: 'company', feed: null, title: firm.name, text: 'A company’s file works the other way round: what pushed its shares this week, and whether similar companies moved too.', hold: 9000, run: () => this.show.company(firm.symbol, firm.name) });
      if (seller) stops.push({ id: 'country', feed: null, title: seller.name, text: `The biggest seller, with ${Math.round(seller.share)}% of world exports${pick.trade_year ? ` in ${pick.trade_year}` : ''}. Click any country for a file like this.`, hold: 8000, run: () => this.show.country(seller.iso!, seller.name) });
    }
    if ((dataBridge.getCached<{ stories?: unknown[] }>('brief')?.stories ?? []).length) stops.push({ id: 'brief', feed: null, title: 'Today’s brief', text: 'The stories covered in the most countries, told side by side. The lines show whose press reported each one.', hold: 9500, run: () => this.show.brief() });
    const forces = count('economy', 'factors');
    if (forces) stops.push({ id: 'economy', feed: null, title: 'The economy', text: `${forces} forces, each compared with its own last ten years. Amber means unusual.`, hold: 8000, run: () => this.show.economy() });
    return stops;
  }

  async start(): Promise<void> {
    if (this.running) { this.stop(); this.show.close(); return; }
    const me = (this.run = Date.now());
    this.feeds.tourButton.textContent = 'Stop walkthrough';
    this.caption(null, 0, 0);
    const stops = await this.plan();
    for (const [i, stop] of stops.entries()) {
      if (this.run !== me) return;
      this.feeds.highlight(stop.feed);
      this.caption(stop, i, stops.length);
      stop.run();
      await new Promise<void>((done) => { const timer = window.setTimeout(done, stop.hold); this.skip = () => { window.clearTimeout(timer); done(); }; });
    }
    if (this.run !== me) return;
    this.stop();
    this.show.close();
    void this.map.toOrbit();
  }

  /** The strip along the bottom: which stop this is, and what it shows. */
  caption(stop: Stop | null, at: number, of: number): void {
    const track = h('div', { class: 'track', 'aria-hidden': 'true' }, ...Array.from({ length: of }, (_, i) => h('i', { class: i < at ? 'done' : i === at ? 'now' : '' })));
    if (stop) (track.children[at] as HTMLElement | undefined)?.style.setProperty('--hold', `${stop.hold}ms`);
    replaceChildren(this.el, track,
      h('div', { class: 'says' }, h('h2', null, stop?.title ?? 'Choosing today’s examples'), h('p', null, stop?.text ?? 'Every stop comes from what is happening now.')),
      ...(stop ? [h('button', { onClick: () => { this.stop(); } }, 'Stay here'), h('button', { class: 'next', onClick: () => this.skip?.() }, at === of - 1 ? 'Finish' : 'Next')] : []));
    this.el.classList.add('open');
  }
}
