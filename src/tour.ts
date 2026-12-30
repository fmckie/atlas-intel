// ============================================================================
// Atlas Intel — Walkthrough
// Visits one real object from each feed and opens its file.
// ============================================================================

import type { MapContainer } from '@/components/MapContainer';
import type { FeedsPanel } from '@/components/FeedsPanel';
import { fetchFlight } from '@/components/TargetFile';
import type { DrawnKind } from '@/globe/ObjectLayer';
import type { MapMarker } from '@/types/index';

const num = (v: unknown) => (typeof v === 'number' ? v : 0);
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const HOLD = 7600; // includes about 3 seconds of flying there

export class Tour {
  private run = 0;
  constructor(private map: MapContainer, private feeds: FeedsPanel, private open: (m: MapMarker) => void, private close: () => void,
    private current: () => string | null) {}

  get running(): boolean { return this.run > 0; }

  stop(): void {
    this.run = 0;
    this.feeds.highlight(null);
    this.feeds.tourButton.textContent = 'Start walkthrough';
  }

  /** The five stops, chosen from whatever is in the feeds right now. */
  async plan(): Promise<[string, MapMarker][]> {
    const globe = this.map.getGlobe(), objects = globe?.getObjects();
    if (!globe || !objects) return [];
    const all = (k: DrawnKind) => objects.all(k), stops: [string, MapMarker | undefined][] = [];

    // An airliner in daylight whose route is known
    const planes = all('flight').filter((m) => m.data?.category === 'commercial' && num(m.data.alt) > 8500 && /^[A-Z]{3}\d/.test(String(m.data.callsign)) && globe.daylight(m) > 0.97)
      .sort((a, b) => String(a.data?.icao24).localeCompare(String(b.data?.icao24)));
    let plane: MapMarker | undefined;
    for (let i = 0; i < 14 && !plane && planes.length; i++) {
      const m = planes[Math.floor(((i + 0.5) * planes.length) / 14)], intel = await fetchFlight(m);
      if (intel?.route?.airline && /boeing|airbus/i.test(intel.aircraft?.manufacturer ?? '') && intel.path.length > 12) plane = m;
    }
    stops.push(['flights', plane]);

    const ships = all('vessel').filter((m) => num(m.data?.speed) > 6 && num(m.data?.speed) < 35 && m.data?.destination && m.data?.flag && num(m.data?.length) > 120);
    const size = (m: MapMarker) => num(m.data?.length) + (m.data?.type === 'Cargo ship' ? 60 : 0);
    stops.push(['vessels', ships.sort((a, b) => size(b) - size(a))[0]]);
    stops.push(['wildfires', all('fire').filter((m) => m.data?.confidence !== 'low').sort((a, b) => num(b.data?.frp) - num(a.data?.frp))[0]]);
    stops.push(['earthquakes', [...all('earthquake')].sort((a, b) => num(b.data?.magnitude) - num(a.data?.magnitude))[0]]);
    const drop = (m: MapMarker) => num(m.data?.ships_week) / (num(m.data?.ships_year_ago) || Infinity) || 1;
    stops.push(['chokepoints', this.map.getMarkers().filter((m) => m.kind === 'chokepoint').sort((a, b) => drop(a) - drop(b))[0]]);
    return stops.filter((stop): stop is [string, MapMarker] => !!stop[1]);
  }

  async start(): Promise<void> {
    if (this.running) { this.stop(); this.close(); return; }
    const me = (this.run = Date.now());
    this.feeds.tourButton.textContent = 'Stop walkthrough';
    // Carry on from the file that is already open, if there is one
    const seen = this.current();
    const stops = (await this.plan()).filter(([, m]) => m.kind !== seen);
    for (const [feed, marker] of stops) {
      if (this.run !== me) return;
      this.feeds.highlight(feed);
      this.open(marker);
      await wait(HOLD);
    }
    if (this.run !== me) return;
    this.stop();
    this.close();
  }
}
