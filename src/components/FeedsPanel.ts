// ============================================================================
// Atlas Intel — Data feeds: what is available right now, and how fresh it is
// ============================================================================

import { DATA_SOURCES, dataBridge } from '@/services/data-bridge';
import { live } from '@/services/live-updates';
import { glyph } from '@/globe/symbols';
import { h, replaceChildren, timeAgo } from '@/utils/dom-utils';

type Rec = Record<string, unknown>;
type Rows = Rec[];
export interface Feed { id: string; data: string; name: string; source: string; color: string; layer: string; group: string; rows: (d: Rec) => Rows; at?: (d: Rec) => unknown }

const list = (key: string) => (d: Rec) => (d[key] ?? []) as Rows;
const part = (key: string) => (d: Rec) => ((d[key] as Rec)?.rows ?? []) as Rows;
const fetched = (key: string) => (d: Rec) => (d[key] as Rec)?.fetched;

export const FEEDS: Feed[] = [
  { id: 'flights', data: 'flights', name: 'Aircraft', source: 'OpenSky, adsb.lol', color: '#ffe08a', layer: 'aircraft', group: 'Moving now', rows: list('aircraft') },
  { id: 'vessels', data: 'vessels', name: 'Ships', source: 'Fintraffic, Baltic Sea', color: '#7fe3ff', layer: 'vessels', group: 'Moving now', rows: list('vessels') },
  { id: 'satellites', data: 'sky', name: 'Satellites', source: 'CelesTrak, position now', color: '#bfeaff', layer: 'satellites', group: 'Moving now', rows: part('satellites'), at: fetched('satellites') },
  { id: 'navy', data: 'military_watch', name: 'US Navy groups', source: 'USNI News, weekly', color: '#ffffff', layer: 'us-navy', group: 'Military', rows: part('fleet'), at: fetched('fleet') },
  { id: 'conflict', data: 'military_watch', name: 'Conflict events', source: 'Uppsala, weeks behind', color: '#ff3b4e', layer: 'conflicts', group: 'Military', rows: part('conflict'), at: fetched('conflict') },
  { id: 'gps', data: 'military_watch', name: 'GPS interference', source: 'gpsjam.org, yesterday', color: '#ff4fd8', layer: 'gps-jamming', group: 'Military', rows: part('gps'), at: fetched('gps') },
  { id: 'airspace', data: 'places', name: 'Airspace hazards', source: 'US weather centre, FAA', color: '#ffd166', layer: 'airspace', group: 'Moving now', rows: part('airspace'), at: fetched('airspace') },
  { id: 'cyber', data: 'cyber', name: 'Botnet servers', source: 'abuse.ch', color: '#ff8ad8', layer: 'botnets', group: 'Military', rows: list('threats') },
  { id: 'chokepoints', data: 'chokepoints', name: 'Shipping routes', source: 'IMF PortWatch', color: '#ffc043', layer: 'chokepoints', group: 'Trade and industry', rows: list('chokepoints') },
  { id: 'ports', data: 'ports', name: 'Ports', source: 'IMF PortWatch', color: '#58b7ff', layer: 'ports', group: 'Trade and industry', rows: part('ports'), at: fetched('ports') },
  { id: 'company_sites', data: 'company_sites', name: 'Company sites', source: 'Wikidata, share prices', color: '#c79bff', layer: 'company-sites', group: 'Trade and industry', rows: list('sites'), at: (d) => d.built },
  { id: 'power', data: 'power_stations', name: 'Power stations', source: 'WRI, 500 MW and over, to 2021', color: '#c4ff4d', layer: 'power-grid', group: 'Trade and industry', rows: list('stations'), at: () => null },
  { id: 'cables', data: 'cables', name: 'Undersea cables', source: 'TeleGeography', color: '#39d0ff', layer: 'undersea-cables', group: 'Trade and industry', rows: part('cables'), at: fetched('cables') },
  { id: 'cameras', data: 'cameras', name: 'Street cameras', source: 'London and Finland', color: '#7dffb0', layer: 'cameras', group: 'People and nature', rows: (d) => [...part('london')(d), ...part('finland')(d)], at: fetched('london') },
  { id: 'displaced', data: 'places', name: 'People displaced', source: 'IDMC, last 90 days', color: '#ff9ec2', layer: 'displacement', group: 'People and nature', rows: part('displaced'), at: fetched('displaced') },
  { id: 'wildfires', data: 'wildfires', name: 'Fires', source: 'NASA, strongest 2,000', color: '#ff7a3d', layer: 'wildfires', group: 'People and nature', rows: list('fires') },
  { id: 'earthquakes', data: 'earthquakes', name: 'Earthquakes', source: 'USGS, last 24 hours', color: '#ff9f7a', layer: 'earthquakes', group: 'People and nature', rows: list('earthquakes') },
  { id: 'volcanoes', data: 'places', name: 'Volcanoes', source: 'Smithsonian, this week', color: '#ff5a1f', layer: 'volcanoes', group: 'People and nature', rows: part('volcanoes'), at: fetched('volcanoes') },
  { id: 'aurora', data: 'sky', name: 'Aurora', source: 'NOAA forecast, strongest %', color: '#4dffa0', layer: 'aurora', group: 'People and nature', rows: part('aurora'), at: fetched('aurora') },
  { id: 'launches', data: 'places', name: 'Rocket launches', source: 'Launch Library, next 20', color: '#ffffff', layer: 'launches', group: 'People and nature', rows: part('launches'), at: fetched('launches') },
];

/** The symbol each feed uses on the globe. */
const SYMBOL: Record<string, string> = { flights: 'airliner', vessels: 'cargo', satellites: 'satellite', navy: 'navy', conflict: 'conflict', gps: 'gps-jam', airspace: 'airspace', cyber: 'cyber', chokepoints: 'chokepoint', ports: 'port', company_sites: 'factory', power: 'bolt', cameras: 'camera', displaced: 'displaced', wildfires: 'fire', earthquakes: 'earthquake', volcanoes: 'volcano', launches: 'launch' };

export function feedCount(feed: Feed): number {
  const rows = feed.rows(dataBridge.getCached<Rec>(feed.data) ?? {});
  if (feed.id === 'aurora') return rows.reduce((a, r) => Math.max(a, (r as unknown as number[])[2] ?? 0), 0);
  if (feed.id !== 'earthquakes') return rows.length;
  return rows.filter((q) => Date.now() - new Date(String(q.time)).getTime() < 86_400_000).length;
}

export class FeedsPanel {
  readonly el = h('nav', { class: 'feeds', 'aria-label': 'Data feeds' });
  private rows = new Map<string, HTMLElement>();
  readonly tourButton: HTMLElement;

  constructor(parent: HTMLElement, isOn: (layer: string) => boolean, toggle: (layer: string) => void, onTour: () => void) {
    this.tourButton = h('button', { class: 'tour', onClick: onTour }, 'Start walkthrough');
    for (const feed of FEEDS) {
      const row = h('button', { class: 'feed', 'aria-pressed': 'true', onClick: () => { toggle(feed.layer); row.classList.toggle('off', !isOn(feed.layer)); row.setAttribute('aria-pressed', String(isOn(feed.layer))); } });
      row.style.setProperty('--dot', feed.color);
      if (SYMBOL[feed.id]) { row.style.setProperty('--symbol', `url(${glyph(SYMBOL[feed.id], feed.color)})`); row.classList.add('drawn'); }
      row.classList.toggle('off', !isOn(feed.layer));
      this.rows.set(feed.id, row);
      dataBridge.on(feed.data, () => this.render(feed));
      this.render(feed);
    }
    replaceChildren(this.el, ...['Moving now', 'Military', 'Trade and industry', 'People and nature'].flatMap((g) => [h('h2', null, g), ...FEEDS.filter((x) => x.group === g).map((x) => this.rows.get(x.id)!)]), this.tourButton);
    parent.appendChild(this.el);
    live.on(() => this.showLoading());
    setInterval(() => FEEDS.forEach((feed) => this.render(feed)), 30_000);
  }

  private render(feed: Feed): void {
    const data = dataBridge.getCached<Rec>(feed.data), at = data && (feed.at ? feed.at(data) : data.generated_at ?? data.lastUpdate);
    const row = this.rows.get(feed.id)!, age = at ? timeAgo(new Date(String(at)).getTime()) : null;
    const note = feed.id === 'satellites' ? (data?.satellites as Rec | undefined)?.note : null;
    row.title = `${feed.source}${age ? `, updated ${age}` : ''}. ${note ? `${note}. ` : ''}Click to show or hide`;
    row.classList.toggle('short', !!note);
    replaceChildren(row, h('span', { class: 'name' }, feed.name), h('b', null, data ? feedCount(feed).toLocaleString('en-GB') : '–'), h('small', null, age ? age.replace(' ago', '').replace('just now', 'now') : ''));
  }

  /** A moving line under each feed whose data is on its way, and a flash when it lands. */
  private showLoading(): void {
    const loading = new Set(live.link === 'live' ? live.jobs.filter((j) => j.state === 'loading').map((j) => j.file) : []);
    for (const feed of FEEDS) {
      const row = this.rows.get(feed.id)!, file = DATA_SOURCES[feed.data].endpoint.split('/').pop()!, on = loading.has(file), was = row.classList.contains('loading');
      row.classList.toggle('loading', on);
      if (was && !on) { row.classList.add('landed'); window.setTimeout(() => row.classList.remove('landed'), 1400); }
    }
  }

  highlight(id: string | null): void {
    this.rows.forEach((row, key) => row.classList.toggle('active', key === id));
  }
}
