// ============================================================================
// Atlas Intel — Walkthrough: one real example of each kind of thing
// ============================================================================

import type { FeedsPanel } from '@/components/FeedsPanel';
import type { MapContainer } from '@/components/MapContainer';
import { fetchFlight } from '@/components/TargetFile';
import type { MapMarker, MarkerKind } from '@/types/index';

const num = (v: unknown) => (typeof v === 'number' ? v : 0);
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class Tour {
  private run = 0;

  constructor(private map: MapContainer, private feeds: FeedsPanel, private open: (m: MapMarker) => Promise<void>, private close: () => void) {}

  get running(): boolean { return this.run > 0; }

  stop(): void {
    this.run = 0;
    this.feeds.highlight(null);
    this.feeds.tourButton.textContent = 'Start walkthrough';
  }

  /** The stops, chosen from whatever is in the feeds right now. */
  async plan(): Promise<[string, MapMarker][]> {
    const by = new Map<MarkerKind, MapMarker[]>(), stops: [string, MapMarker | undefined][] = [];
    this.map.getMarkers().forEach((m) => by.set(m.kind, [...(by.get(m.kind) ?? []), m]));
    const all = (k: MarkerKind) => by.get(k) ?? [], most = (list: MapMarker[], score: (m: MapMarker) => number) => list.reduce<MapMarker | undefined>((a, b) => (!a || score(b) > score(a) ? b : a), undefined);
    const share = (m: MapMarker, now: string) => (num(m.data?.ships_year_ago) ? num(m.data?.[now]) / num(m.data?.ships_year_ago) : 1);

    stops.push(['satellites', this.map.globe.getSatellites().find('ISS (ZARYA)', 1)[0]]);

    // An airliner in daylight whose route is known
    const planes = all('flight').filter((m) => m.data?.category === 'commercial' && num(m.data.alt) > 8500 && /^[A-Z]{3}\d/.test(String(m.data.callsign)) && this.map.globe.daylight(m) > 0.97).sort((a, b) => a.id.localeCompare(b.id));
    let plane: MapMarker | undefined;
    for (let i = 0; i < 14 && !plane && planes.length; i++) {
      const m = planes[Math.floor(((i + 0.5) * planes.length) / 14)], intel = await fetchFlight(m);
      if (intel?.route?.airline && /boeing|airbus/i.test(intel.aircraft?.manufacturer ?? '') && intel.path.length > 12) plane = m;
    }
    stops.push(['flights', plane]);
    stops.push(['vessels', most(all('vessel').filter((m) => num(m.data?.speed) > 6 && num(m.data?.speed) < 35 && m.data?.destination && m.data?.flag), (m) => num(m.data?.length) + (m.data?.type === 'Cargo ship' ? 60 : 0))]);
    stops.push(['ports', most(all('port').filter((m) => num(m.data?.ships_year_ago) > 200), (m) => -share(m, 'ships'))]);
    stops.push(['cameras', all('camera').find((m) => /tower br/i.test(m.label ?? '')) ?? all('camera')[0]]);
    stops.push(['volcanoes', all('volcano').find((m) => /unrest|new activity/i.test(String(m.data?.status))) ?? all('volcano')[0]]);
    stops.push(['earthquakes', most(all('earthquake'), (m) => num(m.data?.magnitude))]);
    stops.push(['chokepoints', most(all('chokepoint'), (m) => -share(m, 'ships_week'))]);
    return stops.filter((stop): stop is [string, MapMarker] => !!stop[1]);
  }

  async start(): Promise<void> {
    if (this.running) { this.stop(); this.close(); return; }
    const me = (this.run = Date.now());
    this.feeds.tourButton.textContent = 'Stop walkthrough';
    for (const [feed, marker] of await this.plan()) {
      if (this.run !== me) return;
      this.feeds.highlight(feed);
      await this.open(marker);
      await wait(['flight', 'vessel', 'satellite'].includes(marker.kind) ? 8200 : 5600);
    }
    if (this.run !== me) return;
    this.stop();
    this.close();
    void this.map.toOrbit();
  }
}
