// ============================================================================
// Atlas Intel — Data feeds: what is available right now, and how fresh it is
// ============================================================================

import { dataBridge } from '@/services/data-bridge';
import { h, replaceChildren, timeAgo } from '@/utils/dom-utils';

type Rec = Record<string, unknown>;
type Rows = Rec[];
export interface Feed { id: string; data: string; name: string; source: string; color: string; layer: string; rows: (d: Rec) => Rows; at?: (d: Rec) => unknown }

const list = (key: string) => (d: Rec) => (d[key] ?? []) as Rows;
const part = (key: string) => (d: Rec) => ((d[key] as Rec)?.rows ?? []) as Rows;
const fetched = (key: string) => (d: Rec) => (d[key] as Rec)?.fetched;

export const FEEDS: Feed[] = [
  { id: 'flights', data: 'flights', name: 'Aircraft', source: 'OpenSky, adsb.lol', color: '#ffe08a', layer: 'military-flights', rows: list('aircraft') },
  { id: 'vessels', data: 'vessels', name: 'Ships', source: 'Fintraffic, Baltic Sea', color: '#7fe3ff', layer: 'vessels', rows: list('vessels') },
  { id: 'navy', data: 'military_watch', name: 'US Navy groups', source: 'USNI News, weekly', color: '#ffffff', layer: 'us-navy', rows: part('fleet'), at: fetched('fleet') },
  { id: 'conflict', data: 'military_watch', name: 'Conflict events', source: 'Uppsala, weeks behind', color: '#ff3b4e', layer: 'conflicts', rows: part('conflict'), at: fetched('conflict') },
  { id: 'gps', data: 'military_watch', name: 'GPS interference', source: 'gpsjam.org, yesterday', color: '#ff4fd8', layer: 'gps-jamming', rows: part('gps'), at: fetched('gps') },
  { id: 'chokepoints', data: 'chokepoints', name: 'Shipping routes', source: 'IMF PortWatch', color: '#ffc043', layer: 'chokepoints', rows: list('chokepoints') },
  { id: 'ports', data: 'ports', name: 'Ports', source: 'IMF PortWatch', color: '#58b7ff', layer: 'ports', rows: part('ports'), at: fetched('ports') },
  { id: 'company_sites', data: 'company_sites', name: 'Company sites', source: 'Wikidata, share prices', color: '#c79bff', layer: 'company-sites', rows: list('sites'), at: (d) => d.built },
  { id: 'wildfires', data: 'wildfires', name: 'Fires', source: 'NASA, strongest 2,000', color: '#ff7a3d', layer: 'wildfires', rows: list('fires') },
  { id: 'earthquakes', data: 'earthquakes', name: 'Earthquakes', source: 'USGS, last 24 hours', color: '#ff9f7a', layer: 'earthquakes', rows: list('earthquakes') },
];

export function feedCount(feed: Feed): number {
  const rows = feed.rows(dataBridge.getCached<Rec>(feed.data) ?? {});
  if (feed.id !== 'earthquakes') return rows.length;
  return rows.filter((q) => Date.now() - new Date(String(q.time)).getTime() < 86_400_000).length;
}

export class FeedsPanel {
  readonly el = h('nav', { class: 'feeds', 'aria-label': 'Data feeds' });
  private rows = new Map<string, HTMLElement>();
  readonly tourButton: HTMLElement;

  constructor(parent: HTMLElement, isOn: (layer: string) => boolean, toggle: (layer: string) => void, onTour: () => void, onBrief: () => void) {
    this.tourButton = h('button', { class: 'tour', onClick: onTour }, 'Start walkthrough');
    for (const feed of FEEDS) {
      const row = h('button', { class: 'feed', title: `Show or hide ${feed.name.toLowerCase()}`, onClick: () => { toggle(feed.layer); row.classList.toggle('off', !isOn(feed.layer)); } });
      row.style.setProperty('--dot', feed.color);
      row.classList.toggle('off', !isOn(feed.layer));
      this.rows.set(feed.id, row);
      dataBridge.on(feed.data, () => this.render(feed));
      this.render(feed);
    }
    replaceChildren(this.el, h('button', { class: 'open-brief', onClick: onBrief }, 'Open today’s brief'), h('h2', null, 'Data feeds'), ...this.rows.values(), this.tourButton);
    parent.appendChild(this.el);
    setInterval(() => FEEDS.forEach((feed) => this.render(feed)), 30_000);
  }

  private render(feed: Feed): void {
    const data = dataBridge.getCached<Rec>(feed.data), at = data && (feed.at?.(data) ?? data.generated_at ?? data.lastUpdate);
    replaceChildren(this.rows.get(feed.id)!,
      h('span', { class: 'name' }, feed.name), h('b', null, data ? feedCount(feed).toLocaleString('en-GB') : '–'),
      h('small', null, feed.source), h('small', null, at ? timeAgo(new Date(String(at)).getTime()) : 'No data yet'));
  }

  highlight(id: string | null): void {
    this.rows.forEach((row, key) => row.classList.toggle('active', key === id));
  }
}
