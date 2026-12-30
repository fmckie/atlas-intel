// ============================================================================
// Atlas Intel — Target file
// Everything the public sources say about one object. Anything a source doesn't
// give is left out, never filled in.
// ============================================================================

import type { MapMarker } from '@/types/index';
import { h, replaceChildren, timeAgo } from '@/utils/dom-utils';
import { countryAt } from '@/utils/places';

type Data = Record<string, unknown>;
type Row = [string, string | null | undefined];
export interface FlightIntel {
  path: [number, number, number][];
  aircraft: { type?: string; manufacturer?: string; registration?: string; registered_owner?: string } | null;
  route: { callsign_iata?: string; airline?: { name?: string } | null; origin: Airport; destination: Airport } | null;
}
interface Airport { iata_code: string; municipality: string; name: string }

const COMPASS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
const n = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const s = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);
const f = (v: number, digits = 0) => v.toLocaleString('en-GB', { maximumFractionDigits: digits, minimumFractionDigits: digits });
const heading = (v: unknown) => (n(v) === null ? null : `${COMPASS[Math.round(n(v)! / 45) % 8]} (${f(n(v)!)}°)`);
const position = (m: MapMarker) => `${f(Math.abs(m.lat), 3)}° ${m.lat >= 0 ? 'N' : 'S'}, ${f(Math.abs(m.lng), 3)}° ${m.lng >= 0 ? 'E' : 'W'}`;
const when = (v: unknown) => {
  const d = new Date(String(v));
  return Number.isNaN(d.getTime()) ? null : `${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })}, ${d.toISOString().slice(11, 16)} UTC`;
};

export async function fetchFlight(m: MapMarker): Promise<FlightIntel | null> {
  try {
    const call = String(m.data?.callsign ?? '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    const r = await fetch(`/api/intel/flight/${m.data?.icao24}?callsign=${call}`);
    return r.ok ? await r.json() : null;
  } catch {
    return null;
  }
}

export class TargetFile {
  readonly el = h('aside', { class: 'target-file', 'aria-live': 'polite' });
  private open_: string | null = null;

  constructor(parent: HTMLElement, private onPath: (path: FlightIntel['path']) => void, private onClose: () => void) {
    parent.appendChild(this.el);
    window.addEventListener('keydown', (e) => { if (e.key === 'Escape') this.close(); });
  }

  get isOpen(): boolean { return this.open_ !== null; }

  close(): void {
    if (!this.open_) return;
    this.open_ = null;
    this.el.classList.remove('open');
    this.onClose();
  }

  async open(m: MapMarker): Promise<void> {
    this.open_ = m.id;
    const d = (m.data ?? {}) as Data, still = () => this.open_ === m.id;
    this.el.classList.add('open');
    switch (m.kind) {
      case 'flight': {
        this.flight(m, d, null, null, true);
        const [intel, country] = await Promise.all([fetchFlight(m), countryAt(m.lat, m.lng)]);
        if (!still()) return;
        this.flight(m, d, intel, country, false);
        if (intel?.path.length) this.onPath(intel.path);
        break;
      }
      case 'vessel': this.vessel(m, d); break;
      case 'fire': {
        this.fire(m, d, null);
        const country = await countryAt(m.lat, m.lng);
        if (still()) this.fire(m, d, country);
        break;
      }
      case 'earthquake': {
        this.quake(m, d, null);
        try {
          const r = await fetch(`/api/intel/quake/${d.id}`);
          if (r.ok && still()) this.quake(m, d, await r.json());
        } catch { /* the basics are already on screen */ }
        break;
      }
      case 'chokepoint': this.route(m, d); break;
      default:
        this.show(m.kind, m.label ?? m.kind, null, Object.entries(d).filter(([, v]) => ['string', 'number'].includes(typeof v)).slice(0, 12).map(([k, v]) => [k.replace(/_/g, ' '), String(v)]), null, '');
    }
  }

  private show(kind: string, title: string, lead: string | Node | null, rows: Row[], picture: Node | null, source: string): void {
    replaceChildren(this.el,
      h('header', null, h('span', { class: 'kind' }, kind), h('button', { 'aria-label': 'Close file', onClick: () => this.close() }, '×')),
      h('h2', null, title),
      ...(lead ? [typeof lead === 'string' ? h('p', { class: 'lead' }, lead) : lead] : []),
      ...(picture ? [picture] : []),
      h('dl', null, ...rows.filter((r): r is [string, string] => !!r[1]).map(([k, v]) => h('div', null, h('dt', null, k), h('dd', null, v)))),
      h('footer', null, source));
  }

  private picture(src: string, caption: string): HTMLElement {
    const img = h('img', { src, alt: caption }) as HTMLImageElement;
    const figure = h('figure', { class: 'loading' }, img, h('figcaption', null, caption));
    img.addEventListener('load', () => figure.classList.remove('loading'));
    img.addEventListener('error', () => figure.remove());
    return figure;
  }

  private flight(m: MapMarker, d: Data, intel: FlightIntel | null, country: string | null, loading: boolean): void {
    const r = intel?.route, a = intel?.aircraft, alt = n(d.alt), speed = n(d.speed), climb = n(d.vertical_rate);
    const military = d.category === 'military' || !!d.military;
    const lead = r ? h('div', { class: 'journey' },
      h('div', null, h('b', null, r.origin.iata_code), h('span', null, r.origin.municipality)),
      h('i', null, ''),
      h('div', null, h('b', null, r.destination.iata_code), h('span', null, r.destination.municipality)))
      : loading ? 'Looking up this aircraft…' : null;
    this.show(military ? 'Military aircraft' : 'Aircraft', r?.callsign_iata ?? s(d.callsign) ?? String(d.icao24).toUpperCase(), lead, [
      ['Airline', r?.airline?.name ?? (a?.registered_owner || null)],
      ['Aircraft', a?.type ? `${a.manufacturer ?? ''} ${a.type}`.trim() : null],
      ['Registration', a?.registration],
      ['Altitude', d.on_ground ? 'On the ground' : alt === null ? null : `${f(alt)} m (${f(alt * 3.28084)} ft)`],
      ['Speed', speed === null ? null : `${f(speed * 1.852)} km/h`],
      ['Heading', heading(d.heading)],
      ['Climbing', climb === null || d.on_ground ? null : climb > 0.8 ? 'Yes' : climb < -0.8 ? 'Descending' : 'Level flight'],
      ['Over', country ?? (loading ? null : 'Open water')],
      ['Position', position(m)],
    ], null, `OpenSky Network, ${timeAgo(m.timestamp ?? Date.now())}${r || a ? '. Usual route and aircraft: adsbdb' : ''}`);
  }

  private vessel(m: MapMarker, d: Data): void {
    const speed = n(d.speed), length = n(d.length), width = n(d.width), draught = n(d.draught);
    this.show(s(d.type) ?? 'Ship', s(d.name) ?? m.label ?? 'Unnamed ship', s(d.destination) ? h('div', { class: 'journey ship' }, h('div', null, h('span', null, 'Reported destination'), h('b', null, s(d.destination)!))) : null, [
      ['Flag', s(d.flag)],
      ['Status', s(d.status)],
      ['Speed', speed === null ? null : `${f(speed, 1)} knots`],
      ['Heading', heading(d.heading)],
      ['Due', s(d.eta)],
      ['Size', length && width ? `${f(length)} m long, ${f(width)} m wide` : null],
      ['Draught', draught ? `${f(draught, 1)} m` : null],
      ['IMO number', n(d.imo) ? String(d.imo) : null],
      ['Position', position(m)],
    ], null, `Fintraffic / digitraffic.fi (CC BY 4.0), heard ${timeAgo(m.timestamp ?? Date.now())}`);
  }

  private fire(m: MapMarker, d: Data, country: string | null): void {
    const day = String(d.detected).slice(0, 10), frp = n(d.frp);
    const url = 'https://wvs.earthdata.nasa.gov/api/v1/snapshot?' + new URLSearchParams({
      REQUEST: 'GetSnapshot', TIME: day, BBOX: [m.lat - 0.45, m.lng - 0.62, m.lat + 0.45, m.lng + 0.62].map((v) => v.toFixed(3)).join(','),
      CRS: 'EPSG:4326', LAYERS: 'VIIRS_NOAA20_CorrectedReflectance_TrueColor', FORMAT: 'image/jpeg', WIDTH: '640', HEIGHT: '464' });
    this.show('Fire', country ?? 'Fire detected', null, [
      ['Detected', when(d.detected)],
      ['Heat output', frp === null ? null : `${f(frp)} megawatts`],
      ['Confidence', s(d.confidence)],
      ['Satellite', d.satellite === 'N20' ? 'NOAA-20' : d.satellite === 'N21' ? 'NOAA-21' : s(d.satellite)],
      ['Position', position(m)],
    ], this.picture(url, `From space on ${when(`${day}T00:00Z`)?.split(',')[0]}`), 'NASA FIRMS. Image: NASA Worldview');
  }

  private quake(m: MapMarker, d: Data, more: Data | null): void {
    const mag = n(d.magnitude), depth = n(d.depth), felt = n(more?.felt) ?? n(d.felt), mmi = n(more?.mmi);
    const shaking = mmi === null ? null : ['Not felt', 'Weak', 'Weak', 'Light', 'Moderate', 'Strong', 'Very strong', 'Severe', 'Violent', 'Extreme'][Math.max(0, Math.min(9, Math.round(mmi) - 1))];
    const map = s(more?.shakemap);
    this.show('Earthquake', `Magnitude ${mag === null ? '?' : f(mag, 1)}`, s(d.place), [
      ['Time', when(d.time)],
      ['Depth', depth === null ? null : `${f(depth)} km`],
      ['Strongest shaking', shaking],
      ['Felt reports', felt ? f(felt) : null],
      ['Damage alert', s(more?.alert)],
      ['Position', position(m)],
    ], map ? this.picture(map, 'Shaking map') : null, 'US Geological Survey');
  }

  private route(m: MapMarker, d: Data): void {
    const now = n(d.ships_week) ?? 0, before = n(d.ships_year_ago), weekly = (d.weekly ?? []) as [string, number][];
    const change = before ? Math.round((now / before - 1) * 100) : null;
    this.show('Shipping route', String(d.name), h('div', { class: 'figures' },
      h('div', null, h('b', null, before === null ? '–' : f(before)), h('span', null, 'ships a day, a year ago')),
      h('div', { class: change !== null && change < -30 ? 'bad' : '' }, h('b', null, f(now)), h('span', null, 'ships a day now'))), [
      ['Change', change === null ? null : `${change > 0 ? '+' : ''}${change}%`],
      ['Latest count', when(`${d.as_of}T00:00Z`)?.split(',')[0]],
      ['Position', position(m)],
    ], weekly.length > 8 ? this.chart(weekly) : null, 'IMF PortWatch, daily counts published weekly');
  }

  private chart(weekly: [string, number][]): HTMLElement {
    const W = 320, H = 120, top = Math.max(...weekly.map((w) => w[1]), 1);
    const x = (i: number) => (i / (weekly.length - 1)) * W, y = (v: number) => H - 6 - (v / top) * (H - 14);
    const line = weekly.map(([, v], i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join('');
    const month = (v: string) => new Date(v).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' });
    const figure = h('figure', { class: 'chart' });
    figure.innerHTML = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Average ships a day, week by week"><path class="area" d="${line}L${W} ${H}L0 ${H}Z"/><path class="line" pathLength="1" d="${line}"/></svg>`;
    figure.append(h('figcaption', null, h('span', null, month(weekly[0][0])), h('span', null, 'Ships a day, weekly average'), h('span', null, month(weekly[weekly.length - 1][0]))));
    return figure;
  }
}
