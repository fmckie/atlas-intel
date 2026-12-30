// ============================================================================
// Atlas Intel — Data feeds: what is available right now, and how fresh it is
// ============================================================================

import { dataBridge } from '@/services/data-bridge';
import { h, replaceChildren, timeAgo } from '@/utils/dom-utils';

type Rec = Record<string, unknown>;
export interface Feed { id: string; name: string; source: string; color: string; layer: string; key: string; note?: string }

export const FEEDS: Feed[] = [
  { id: 'flights', name: 'Aircraft', source: 'OpenSky', color: '#ffe08a', layer: 'military-flights', key: 'aircraft' },
  { id: 'vessels', name: 'Ships', source: 'Fintraffic, Baltic Sea', color: '#7fe3ff', layer: 'vessels', key: 'vessels' },
  { id: 'wildfires', name: 'Fires', source: 'NASA, strongest 2,000', color: '#ff7a3d', layer: 'wildfires', key: 'fires' },
  { id: 'earthquakes', name: 'Earthquakes', source: 'USGS, last 24 hours', color: '#ff9f7a', layer: 'earthquakes', key: 'earthquakes' },
  { id: 'chokepoints', name: 'Shipping routes', source: 'IMF PortWatch', color: '#ffc043', layer: 'chokepoints', key: 'chokepoints' },
];

export function feedCount(feed: Feed): number {
  const rows = (dataBridge.getCached<Rec>(feed.id)?.[feed.key] ?? []) as Rec[];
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
      dataBridge.on(feed.id, () => this.render(feed));
      this.render(feed);
    }
    replaceChildren(this.el, h('button', { class: 'open-brief', onClick: onBrief }, 'Open today’s brief'), h('h2', null, 'Data feeds'), ...this.rows.values(), this.tourButton);
    parent.appendChild(this.el);
    setInterval(() => FEEDS.forEach((feed) => this.render(feed)), 30_000);
  }

  private render(feed: Feed): void {
    const data = dataBridge.getCached<Rec>(feed.id), at = data?.generated_at ?? data?.lastUpdate;
    replaceChildren(this.rows.get(feed.id)!,
      h('span', { class: 'name' }, feed.name), h('b', null, data ? feedCount(feed).toLocaleString('en-GB') : '–'),
      h('small', null, feed.source), h('small', null, at ? timeAgo(new Date(String(at)).getTime()) : 'No data yet'));
  }

  highlight(id: string | null): void {
    this.rows.forEach((row, key) => row.classList.toggle('active', key === id));
  }
}
