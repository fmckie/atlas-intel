// ============================================================================
// Atlas Intel — Target file
// Everything the public sources say about one object. Anything a source doesn't
// give is left out, never filled in.
// ============================================================================

import type { MapMarker } from '@/types/index';
import { dataBridge } from '@/services/data-bridge';
import { h, replaceChildren, timeAgo } from '@/utils/dom-utils';
import { sanitizeURL } from '@/utils/sanitize';
import { assetNamed, openAsset, signed } from '@/services/why';
import { countryAt } from '@/utils/places';
import type { SatelliteReading } from '@/globe/SatelliteLayer';

type Data = Record<string, unknown>;
type Row = [string, string | null | undefined];
export interface FlightIntel {
  path: [number, number, number][];
  aircraft: { type?: string; manufacturer?: string; registration?: string; registered_owner?: string } | null;
  route: { callsign_iata?: string; airline?: { name?: string } | null; origin: Airport; destination: Airport } | null;
}
interface Airport { iata_code: string; municipality: string; name: string }

interface Quote { symbol: string; price: number; day: number; week: number; history: number[] }
interface Link { name: string; size: number; points: boolean; effect: number; strength: string }
type Year = { to: string; currency: string } & Record<string, number | undefined>;
interface Trade { year: number; suppliers: Partner[]; customers: Partner[] }
interface StockData {
  peers: { symbol: string; name: string; alike: number; week: number }[]; reason: { title: string; by: string; at: string; url: string } | null;
  quarter: { to: string; profit: number; year_ago: number | null; currency: string } | null;
  week: { total: number; parts: { name: string; moved: number; points: boolean; share: number }[]; own: number; answer: string } | null;
  symbol: string; name: string; exchange: string | null; sector: string | null; business: string | null; about: { text: string; url: string } | null; history: number[];
  accounts: Year[]; split: { name: string; of_100: number }[] | null;
  links: { weeks: number; market: string; per_market_1: number; market_share: number; found: Link[]; none: string[] } | null;
  sites: { id: string; name: string; kind: string }[]; nearby: { site: string; id: string; count: number; kind: string; within_km: number }[];
  index: { weight: number; rank: number; of: number } | null; news: { title: string; by: string; at: string; url: string }[];
}
interface Photo { date: string; cloud: number; url: string }
interface Partner { country: string; share: number }
interface CountryData {
  iso: string; name: string;
  forecast: { deaths: number; before: number | null } | null;
  advice: { level: number; updated: string } | null;
  aircraft: { near: { callsign: string | null; registration: string | null; type: string | null; km: number }[]; count: number; within_km: number };
  conflict: { events: number; deaths: number; to: string | null; worst: { place: string; date: string; deaths: number; sides: string[] }[] };
  ports: { ships: number; ships_year_ago: number; tankers: number; tankers_year_ago: number; to: string; days: number } | null;
  blocked: { blocked: number } | null;
  odds: { question: string; chance: number; week: number; url: string }[];
  sanctions: { date: string; title: string; url: string }[];
  companies: [string, string][];
  economy: { year: number; growth?: number; growth_next?: number; inflation?: number; debt?: number } | null;
  depends: { energy?: [number, number]; trade?: [number, number]; reserves?: [number, number]; remittances?: [number, number]; rate?: [number, string, number]; risk?: [number, string] } | null;
  refugees: { year: number; abroad: number; inside: number } | null;
  hunger: { phase: number; name: string; date: string } | null;
  ransomware: { claims: number; from: string } | null;
  uk_advice: { alerts: string[]; updated: string } | null;
  displaced: Record<string, number>;
  elections: { date: string; what: string }[];
  market: { name: string; price: number; week: number } | null;
  currency: { code: string; price: number; month: number } | null;
  power: { name: string; mw: number; fuel: string }[];
  borders: { port: string; crossing: string; cars: number | null; lorries: number | null }[];
}

const CURRENCY: Record<string, string> = { '': 'USD', L: 'GBp', PA: 'EUR', DE: 'EUR', AS: 'EUR', BR: 'EUR', MI: 'EUR', MC: 'EUR', HE: 'EUR', TO: 'CAD', AX: 'AUD', SI: 'SGD', HK: 'HKD', T: 'JPY', KS: 'KRW', NS: 'INR', BO: 'INR', IS: 'TRY', OL: 'NOK', ST: 'SEK', CO: 'DKK', SW: 'CHF', SR: 'SAR', SA: 'BRL', JO: 'ZAc', SS: 'CNY' };
const MILITARY_TYPES: Record<string, string> = {
  B762: 'KC-46 tanker', K35R: 'KC-135 tanker', C17: 'C-17 transport', C5M: 'C-5 transport', C30J: 'C-130J transport', C130: 'C-130 transport', C27J: 'C-27J transport', A400: 'A400M transport',
  P8: 'P-8 maritime patrol', E3TF: 'E-3 radar aircraft', E3CF: 'E-3 radar aircraft', R135: 'RC-135 surveillance', Q4: 'Global Hawk drone', H60: 'Black Hawk helicopter', H47: 'Chinook helicopter', V22: 'Osprey tiltrotor',
  BE20: 'King Air', TEX2: 'T-6 trainer', T38: 'T-38 trainer', E6: 'E-6 command aircraft', GLF5: 'Gulfstream V', A332: 'A330 tanker or transport',
};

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

interface Portrait { src: string; link: string; by: string; licence: string; site: string; shows: string; exact: boolean }

export class TargetFile {
  readonly el = h('aside', { class: 'target-file', 'aria-live': 'polite' });
  private open_: string | null = null;

  constructor(parent: HTMLElement, private onPath: (path: FlightIntel['path']) => void, private onClose: () => void, private track: () => SatelliteReading | null) {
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
    this.el.scrollTop = 0;
    switch (m.kind) {
      case 'flight': {
        this.flight(m, d, null, null, true);
        const [intel, country] = await Promise.all([fetchFlight(m), countryAt(m.lat, m.lng)]);
        if (!still()) return;
        this.flight(m, d, intel, country, false);
        void this.portrait(m, 'aircraft', String(d.icao24));
        this.companies(m, intel);
        if (intel?.path.length) this.onPath(intel.path);
        break;
      }
      case 'vessel': this.vessel(m, d); void this.portrait(m, 'ship', String(n(d.imo) ?? 0), s(d.type) ?? ''); break;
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
      case 'chokepoint': this.route(m, d); void this.satellite(m); break;
      case 'navy': this.navy(d); break;
      case 'satellite': this.orbiting(m, d); void this.portrait(m, 'satellite', String(d.NORAD_CAT_ID), String(d.OBJECT_NAME)); break;
      case 'camera': this.camera(m, d); break;
      case 'cyber':
        this.show('Botnet server', String(d.ip ?? 'Unknown address'), 'A computer reported for controlling hacked machines. The position is where the address is registered, so it’s approximate.', [['Malware', s(d.malware) ?? s(d.type)], ['Country', s(d.country)], ['First seen', d.first_seen ? when(d.first_seen) : null]], null, 'abuse.ch Feodo Tracker');
        break;
      case 'port': this.port(m, d); void this.satellite(m); break;
      case 'site': this.site(m, d); void this.satellite(m); break;
      case 'conflict': this.event(m, d); void this.satellite(m); break;
      case 'gps-jam': this.interference(m, d); break;
      case 'power':
        this.show('Power station', String(d.name), null, [['Fuel', s(d.fuel)], ['Size', `${f(n(d.mw) ?? 0)} megawatts`], ['Owner', s(d.owner)], ['Country', s(d.country)], ['Position', position(m)]], null,
          `Global Power Plant Database, WRI (CC BY 4.0), last updated in ${d.to}, so it may have closed or changed since. Photo: Copernicus Sentinel-2`);
        void this.satellite(m);
        break;
      case 'displaced':
        this.show('People displaced', `${f(n(d.people) ?? 0)} people`, s(d.event), [['Where', s(d.place)], ['Cause', `${d.cause}${d.type && d.type !== d.cause ? `, ${String(d.type).toLowerCase()}` : ''}`], ['Date', when(`${d.date}T00:00Z`)?.split(',')[0]], ['Reported by', s(d.source)]], null,
          'Internal Displacement Monitoring Centre, provisional. The marker is often the middle of a region, not the exact place');
        break;
      case 'volcano':
        this.show('Volcano', String(d.name), s(d.report), [['Status', s(d.status)], ['Country', s(d.country)], ['Report covers', s(d.week)], ['Position', position(m)]], null, 'Smithsonian Global Volcanism Program and US Geological Survey. Photo: Copernicus Sentinel-2');
        void this.satellite(m);
        break;
      case 'launch':
        this.show('Rocket launch', String(d.name), null, [['Planned for', when(d.when)], ['Purpose', s(d.purpose)], ['Launched by', s(d.by)], ['From', s(d.site)], ['Place', s(d.place)]], null, 'The Space Devs. Launch times often change');
        break;
      case 'airspace':
        this.show('Airspace', String(d.kind), s(d.area), [['Detail', s(d.detail)], ['Up to', n(d.top) ? `${f(n(d.top)!)} ft` : null], ['Until', d.until ? when(d.until) : null], ['Middle of area', position(m)]], null, String(d.source));
        break;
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
      ['Aircraft', (military && MILITARY_TYPES[String(d.type)]) || (a?.type ? `${a.manufacturer ?? ''} ${a.type}`.trim() : s(d.type))],
      ['Registration', a?.registration],
      ['Altitude', d.on_ground ? 'On the ground' : alt === null ? null : `${f(alt)} m (${f(alt * 3.28084)} ft)`],
      ['Speed', speed === null ? null : `${f(speed * 1.852)} km/h`],
      ['Heading', heading(d.heading)],
      ['Climbing', climb === null || d.on_ground ? null : climb > 0.8 ? 'Yes' : climb < -0.8 ? 'Descending' : 'Level flight'],
      ['Over', country ?? (loading ? null : 'Open water')],
      ['Position', position(m)],
    ], null, `${d.type !== undefined ? 'adsb.lol' : 'OpenSky Network'}, ${timeAgo(m.timestamp ?? Date.now())}${r || a ? '. Usual route and aircraft: adsbdb' : ''}`);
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
    const change = before ? Math.round((now / before - 1) * 100) : null, v = d.verified as { day: number; week: number; below: number | null; from: string; to: string; source: string } | null | undefined;
    if (v) {
      const date = (t: string) => when(`${t}T00:00Z`)?.split(',')[0] ?? t;
      this.show('Shipping route', String(d.name), h('div', { class: 'figures' },
        h('div', { class: 'bad' }, h('b', null, `${f(v.day)}+`), h('span', null, 'ships a day, verified')),
        h('div', null, h('b', null, v.below ? `−${v.below}%` : '–'), h('span', null, 'against before the war'))), [
        ['Counted', `${date(v.from)} to ${date(v.to)}`],
        ['Ships that week', `At least ${f(v.week)}`],
        ['With their signal on', `${f(now)} a day`],
        ['Position', position(m)],
      ], weekly.length > 8 ? this.chart(weekly) : null, `${v.source}. The chart is IMF PortWatch, which only sees ships that broadcast a signal, so its latest weeks are far too low`);
      return;
    }
    this.show('Shipping route', String(d.name), h('div', { class: 'figures' },
      h('div', null, h('b', null, before === null ? '–' : f(before)), h('span', null, 'ships a day, a year ago')),
      h('div', { class: change !== null && change < -30 ? 'bad' : '' }, h('b', null, f(now)), h('span', null, 'ships a day now'))), [
      ['Change', change === null ? null : `${change > 0 ? '+' : ''}${change}%`],
      ['Latest count', when(`${d.as_of}T00:00Z`)?.split(',')[0]],
      ['Position', position(m)],
    ], weekly.length > 8 ? this.chart(weekly) : null, 'IMF PortWatch, daily counts published weekly');
  }

  private navy(d: Data): void {
    const ships = (d.ships ?? []) as { name: string; kind: string }[];
    const carriers = ships.filter((x) => x.kind === 'aircraft carrier').length;
    this.show('US Navy', String(d.area), `${ships.length} ships reported here${carriers ? `, including ${carriers === 1 ? 'an aircraft carrier' : `${carriers} aircraft carriers`}` : ''}. The marker shows the sea area, not an exact position.`, [
      ['Reported', when(`${d.published}T00:00Z`)?.split(',')[0]],
      ...ships.map((x): Row => [x.kind, x.name]),
    ], null, 'USNI News Fleet and Marine Tracker. Ships may have moved since');
  }

  private port(m: MapMarker, d: Data): void {
    const now = n(d.ships) ?? 0, before = n(d.ships_year_ago) ?? 0, tank = n(d.tankers) ?? 0, tankBefore = n(d.tankers_year_ago) ?? 0;
    this.show('Port', String(d.name), h('div', { class: 'figures' },
      h('div', null, h('b', null, f(before)), h('span', null, 'ship visits, a year ago')),
      h('div', { class: before >= 20 && now < before * 0.6 ? 'bad' : '' }, h('b', null, f(now)), h('span', null, `ship visits, last ${d.days} days`))), [
      ['Country', s(d.country)],
      ['Tankers', tank || tankBefore ? `${f(tank)}, against ${f(tankBefore)} a year ago` : null],
      ['Main goods', ((d.goods ?? []) as string[]).join(', ')],
      ['Share of country’s sea imports', n(d.import_share) ? `${f(n(d.import_share)!)}%` : null],
      ['Share of country’s sea exports', n(d.export_share) ? `${f(n(d.export_share)!)}%` : null],
      ['Counted to', when(`${d.to}T00:00Z`)?.split(',')[0]],
    ], null, 'IMF PortWatch, from ship signals, so ships with their signal off aren’t counted. Photo: Copernicus Sentinel-2');
  }

  private site(m: MapMarker, d: Data): void {
    this.show(String(d.kind), String(d.name), null, [['Owner or operator', s(d.company)], ['Listed on', s(d.exchange)], ['Position', position(m)]], null,
      'Wikidata, which can be out of date. Prices: Yahoo Finance. Photo: Copernicus Sentinel-2');
    this.insert(this.share(String(d.company), String(d.symbol)));
  }

  private event(m: MapMarker, d: Data): void {
    const deaths = n(d.deaths) ?? 0;
    this.show(String(d.kind), String(d.place), s(d.headline), [
      ['Date', when(`${d.date}T00:00Z`)?.split(',')[0]],
      ['Country', s(d.country)],
      ['Between', ((d.sides ?? []) as string[]).join(' and ')],
      ['Deaths', deaths ? `${f(deaths)}, best estimate` : 'None recorded'],
      ['Position', position(m)],
    ], null, 'UCDP, Uppsala University (CC BY 4.0), preliminary. Photo: Copernicus Sentinel-2');
  }

  private interference(m: MapMarker, d: Data): void {
    this.show('GPS interference', `${d.affected} of ${d.aircraft} aircraft affected`, 'Aircraft here reported poor GPS accuracy. That’s often a sign of jamming, but it doesn’t show who is doing it.', [
      ['Date', when(`${d.date}T00:00Z`)?.split(',')[0]], ['Position', position(m)]], null, 'gpsjam.org');
  }

  /** A satellite, with its height, speed and position worked out every second. */
  private orbiting(m: MapMarker, d: Data): void {
    const turns = n(d.MEAN_MOTION) ?? 0, live = { height: h('b', null, '–'), speed: h('b', null, '–'), over: h('dd', null, '–'), at: h('dd', null, '–') };
    this.show(`${d.KIND} satellite`, String(d.OBJECT_NAME), h('div', { class: 'figures' }, h('div', null, live.height, h('span', null, 'km above the ground')), h('div', null, live.speed, h('span', null, 'km/h'))), [
      ['Once around takes', turns ? (turns < 1.1 ? 'One day, so it stays over the same area' : `${f(1440 / turns)} minutes`) : null],
      ['Launched', /^\d{4}/.exec(String(d.OBJECT_ID))?.[0]],
      ['Tilt to the equator', `${f(n(d.INCLINATION) ?? 0, 1)}°`],
      ['Catalogue number', String(d.NORAD_CAT_ID)],
      ['Orbit measured', when(`${d.EPOCH}Z`)],
    ], null, 'CelesTrak, from US Space Force tracking. The position is calculated from the last measured orbit, so it can be a few km out');
    this.el.querySelector('dl')!.prepend(h('div', null, h('dt', null, 'Over'), live.over), h('div', null, h('dt', null, 'Position'), live.at));
    let asked = 0;
    const tick = () => {
      if (this.open_ !== m.id) return window.clearInterval(timer);
      const r = this.track();
      if (!r) return;
      live.height.textContent = f(r.km);
      live.speed.textContent = f(r.kmh);
      live.at.textContent = position({ ...m, lat: r.lat, lng: r.lng });
      if (Date.now() - asked > 5000) { asked = Date.now(); void countryAt(r.lat, r.lng).then((c) => { live.over.textContent = c ?? 'Open water'; }); }
    };
    const timer = window.setInterval(tick, 1000);
    window.setTimeout(tick, 60);
  }

  /** A street camera: its own latest picture or clip, straight from the operator. */
  private camera(m: MapMarker, d: Data): void {
    const fresh = () => `${sanitizeURL(String(d.image))}?t=${Date.now()}`;
    const view = d.video ? h('video', { src: `${sanitizeURL(String(d.video))}?t=${Date.now()}`, poster: fresh(), autoplay: '', muted: '', loop: '', playsinline: '', controls: '' }) as HTMLVideoElement : h('img', { src: fresh(), alt: `View from ${d.name}` }) as HTMLImageElement;
    if (view instanceof HTMLVideoElement) view.muted = true;
    const figure = h('figure', { class: 'camera' }, view, h('figcaption', null, d.video ? 'Latest clip, a few minutes old' : 'Latest picture, up to 15 minutes old'));
    view.addEventListener('error', () => { replaceChildren(figure, h('figcaption', null, 'This camera isn’t sending a picture right now.')); });
    this.show('Street camera', String(d.name), null, [['Looking', s(d.view)], ['Position', position(m)]], figure, String(d.source));
    const timer = window.setInterval(() => { if (this.open_ !== m.id) window.clearInterval(timer); else if (view instanceof HTMLImageElement) view.src = fresh(); }, 60_000);
  }

  /** Put something between the headline and the table. */
  private insert(el: HTMLElement | null): void {
    if (el) this.el.insertBefore(el, this.el.querySelector('dl'));
  }

  private share(company: string, symbol: string): HTMLElement | null {
    const q = (dataBridge.getCached<{ shares: { rows: Quote[] } }>('shares')?.shares.rows ?? []).find((x) => x.symbol === symbol);
    if (!q) return null;
    const lo = Math.min(...q.history), hi = Math.max(...q.history), up = q.week >= 0;
    const line = q.history.map((v, i) => `${i ? 'L' : 'M'}${((i / (q.history.length - 1)) * 100).toFixed(1)} ${(26 - ((v - lo) / (hi - lo || 1)) * 24).toFixed(1)}`).join('');
    const el = h('button', { class: `share ${up ? 'up' : 'down'}`, title: `Open ${company}’s share file`, onClick: () => { window.dispatchEvent(new CustomEvent('atlas:stock-file', { detail: { symbol, name: company } })); } },
      h('div', null, h('span', null, company), h('b', null, `${f(q.price, q.price < 1000 ? 2 : 0)} ${CURRENCY[symbol.includes('.') ? symbol.split('.').pop()! : ''] ?? ''}`)),
      h('i', null, ''), h('div', null, h('span', null, symbol), h('b', null, `${up ? '+' : '−'}${f(Math.abs(q.week), 1)}% this week`)));
    el.querySelector('i')!.innerHTML = `<svg viewBox="0 0 100 28" preserveAspectRatio="none" aria-hidden="true"><path d="${line}"/></svg>`;
    return el;
  }

  /** Listed companies behind an aircraft: its airline and its maker. */
  private companies(m: MapMarker, intel: FlightIntel | null): void {
    const known = dataBridge.getCached<{ airlines: Record<string, [string, string]>; makers: Record<string, [string, string]> }>('aviation_companies');
    if (!known) return;
    const airline = known.airlines[String(m.data?.callsign ?? '').slice(0, 3).toUpperCase()];
    const made = `${intel?.aircraft?.manufacturer ?? ''} ${intel?.aircraft?.type ?? ''}`.toLowerCase();
    const maker = Object.entries(known.makers).find(([k]) => made.includes(k))?.[1];
    if (airline) this.insert(this.share(airline[0], airline[1]));
    if (maker) this.insert(this.share(`${maker[0]}, the maker`, maker[1]));
  }

  /** A photo of this exact aircraft, ship or satellite, or a typical one that says so. Always with its photographer. */
  private async portrait(m: MapMarker, kind: 'aircraft' | 'ship' | 'satellite', ident: string, extra = ''): Promise<void> {
    const p = await fetch(`/api/intel/photo/${kind}/${ident}?extra=${encodeURIComponent(extra)}`).then(async (r) => (r.ok ? ((await r.json()) as { photo: Portrait | null }).photo : null)).catch(() => null);
    if (!p || this.open_ !== m.id || this.el.querySelector('.portrait')) return;
    const img = h('img', { src: sanitizeURL(p.src), alt: p.exact ? `Photo of ${m.label ?? 'this one'}` : p.shows, referrerpolicy: 'no-referrer' }) as HTMLImageElement;
    const figure = h('figure', { class: `portrait${p.exact ? '' : ' typical'}` }, h('a', { href: sanitizeURL(p.link), target: '_blank', rel: 'noopener noreferrer', title: 'See the original' }, img),
      h('figcaption', null, p.exact ? p.shows : `Not this one. ${p.shows}`, h('small', null, `${p.by}${p.licence ? `, ${p.licence}` : ''}, ${p.site}`)));
    img.addEventListener('error', () => figure.remove());
    this.el.querySelector('h2')?.after(figure);
  }

  /** The latest clear satellite photo of this place, with one from a year earlier to compare. */
  private async satellite(m: MapMarker): Promise<void> {
    const caption = h('figcaption', null, 'Finding the latest clear satellite photo…');
    const figure = h('figure', { class: 'satellite' }, caption);
    this.insert(figure);
    let found: { recent: Photo | null; before: Photo | null } | null = null;
    try {
      const r = await fetch(`/api/intel/satellite?lat=${m.lat.toFixed(4)}&lng=${m.lng.toFixed(4)}`);
      if (r.ok) found = await r.json();
    } catch { /* shown as missing below */ }
    if (this.open_ !== m.id) return;
    if (!found?.recent) {
      caption.textContent = 'No clear satellite photo in the last 45 days.';
      return;
    }
    const img = h('img', { alt: `Satellite photo of ${m.label ?? 'this place'}` }) as HTMLImageElement;
    const day = (p: Photo) => new Date(p.date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
    const buttons = [found.recent, found.before].filter((p): p is Photo => !!p).map((p) => {
      const b = h('button', { onClick: () => pick(p, b) }, day(p));
      return b;
    });
    const pick = (p: Photo, b: HTMLElement) => {
      figure.classList.add('loading');
      img.src = p.url;
      buttons.forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    };
    img.addEventListener('load', () => figure.classList.remove('loading'));
    img.addEventListener('error', () => { caption.textContent = 'The satellite photo didn’t load.'; img.remove(); });
    replaceChildren(figure, img, h('div', { class: 'dates' }, ...buttons));
    pick(found.recent, buttons[0]);
  }

  /** A company: where its money goes, what its price has moved with, and where its sites are. */
  /** Marks who sells and buys something on the globe, or clears the marks. */
  private section(title: string, ...parts: (HTMLElement | null)[]): void {
    const shown = parts.filter((p): p is HTMLElement => !!p);
    if (shown.length) this.el.insertBefore(h('section', null, h('h3', null, title), ...shown), this.el.querySelector('footer'));
  }

  /** One price: what happened, why, and who feels it. */

  /** Trade figures arrive after the rest of the file, so nothing waits for them. */
  private async fillTrade(id: string, iso: string, slot: HTMLElement): Promise<void> {
    let t: Trade | null = null;
    try {
      const r = await fetch(`/api/intel/country/${iso}/trade`);
      if (r.ok) t = (await r.json()).trade;
    } catch { /* handled below */ }
    if (this.open_ !== id) return;
    const list = (title: string, rows: Partner[]) => h('section', null, h('h3', null, title), ...rows.map((x) => h('p', { class: 'line' }, h('span', null, x.country), h('b', null, `${x.share}%`))));
    if (t?.suppliers.length || t?.customers.length) slot.replaceWith(list(`Main suppliers, ${t.year}`, t.suppliers), list(`Main customers, ${t.year}`, t.customers));
    else replaceChildren(slot, h('h3', null, 'Who it trades with'), h('p', { class: 'note' }, 'No trade figures could be fetched just now.'));
  }

  async openStock(symbol: string, name: string): Promise<void> {
    const id = `stock-${symbol}`;
    this.open_ = id;
    this.el.classList.add('open');
    this.show('Company', name, 'Putting this file together…', [], null, '');
    let c: StockData | null = null;
    try {
      const r = await fetch(`/api/intel/stock/${encodeURIComponent(symbol)}`);
      if (r.ok) c = await r.json();
    } catch { /* handled below */ }
    if (this.open_ !== id) return;
    if (!c) return this.show('Company', name, 'This company’s file couldn’t be opened. Try again in a moment.', [], null, '');
    const last = c.accounts.at(-1), money = (v: number | undefined) => (v === undefined ? null : `${Math.abs(v) >= 1e12 ? `${f(v / 1e12, 2)} trillion` : Math.abs(v) >= 1e9 ? `${f(v / 1e9, 1)} billion` : `${f(v / 1e6)} million`} ${last?.currency ?? ''}`.trim());
    const year = (y: Year) => `Year to ${new Date(`${y.to}T12:00Z`).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' })}`;
    this.show(c.sector ?? 'Company', c.name, c.week?.answer ?? c.about?.text ?? null, [
      ['Share code', [c.symbol, c.exchange].filter(Boolean).join(', ')], ['Business', s(c.business)],
      ['In the S&P 500', c.index ? `${f(c.index.weight, 2)}% of the index, number ${c.index.rank} of ${c.index.of}` : null],
    ], null, 'Accounts, prices and headlines: Yahoo Finance, for personal use. Description: Wikipedia. Sites: Wikidata, which can be incomplete. Past links don’t show cause, and may not continue. This isn’t financial advice');
    if (c.history.length > 10) this.insert(this.twoYears(c.history));
    const section = (title: string, ...rows: (HTMLElement | null)[]) => {
      const shown = rows.filter((r): r is HTMLElement => !!r);
      if (shown.length) this.el.insertBefore(h('section', null, h('h3', null, title), ...shown), this.el.querySelector('footer'));
    };
    const line = (left: string, right: string | null) => (right ? h('p', { class: 'line' }, h('span', null, left), h('b', null, right)) : null);
    if (c.week && Math.abs(c.week.total) >= 0.5) {
      const w = c.week, most = Math.max(...w.parts.map((x) => Math.abs(x.share)), Math.abs(w.own), 0.1);
      const row = (label: HTMLElement | string, share: number) => { const bar = h('i', { class: share >= 0 ? 'up' : 'down' }); bar.style.width = `${(Math.abs(share) / most) * 50}%`; return h('p', { class: 'pull' }, h('span', null, label), h('span', { class: 'track' }, bar), h('b', null, `${signed(share)}%`)); };
      section('What pushed the share price this week',
        ...w.parts.map((x) => { const a = assetNamed(x.name), text = `${x.name[0].toUpperCase()}${x.name.slice(1)} ${Math.abs(x.moved) < 0.05 ? 'didn’t move' : `${x.moved > 0 ? 'rose' : 'fell'} ${Math.abs(x.moved).toFixed(x.points ? 2 : 1)}${x.points ? ' points' : '%'}`}`; return row(a ? h('button', { class: 'go', title: 'See why', onClick: () => openAsset(a.id) }, text) : text, x.share); }),
        row('Everything else', w.own), h('p', { class: 'note' }, 'Worked out from how it moved with these over two years. “Everything else” is what they can’t explain, such as company news.'));
    }
    if (c.reason) section('A reason given', h('p', null, h('a', { href: sanitizeURL(c.reason.url), target: '_blank', rel: 'noopener noreferrer' }, c.reason.title), h('small', null, `${c.reason.by}, ${when(c.reason.at)?.split(',')[0] ?? ''}`)));
    if (c.peers.length) section('Companies that usually move like it',
      ...c.peers.map((x) => h('p', { class: 'line' }, h('button', { class: 'go', onClick: () => { window.dispatchEvent(new CustomEvent('atlas:stock-file', { detail: { symbol: x.symbol, name: x.name } })); } }, x.name), h('b', { class: x.week >= 0 ? 'up' : 'down' }, `${signed(x.week)}%`))),
      h('p', { class: 'note' }, 'This week’s move. Picked from the same part of the S&P 500 by how closely two years of weekly moves match, with the whole market’s moves taken out.'));
    if (c.week && c.about) section('What it does', h('p', null, c.about.text));
    if (c.split && last) {
      const bar = h('div', { class: 'split', 'aria-hidden': 'true' }, ...c.split.map(() => h('i', null)));
      [...bar.children].forEach((el, i) => { (el as HTMLElement).style.flexGrow = String(c!.split![i].of_100); });
      section('Where each 100 of sales goes', bar, ...c.split.map((x, i) => h('p', { class: 'line part' }, h('span', { 'data-part': String(c!.split!.length === 3 && i ? i + 1 : i) }, x.name), h('b', null, f(x.of_100, 1)))), h('p', { class: 'note' }, `${year(last)}.`));
    }
    const l = c.links;
    if (l) {
      const size = (x: Link) => (x.points ? `up ${x.size} points` : `up ${x.size}%`), cap = (t: string) => t[0].toUpperCase() + t.slice(1);
      section('What its share price has moved with',
        line(`When ${l.market} rose 1%`, `${l.per_market_1 >= 0 ? 'up' : 'down'} ${f(Math.abs(l.per_market_1), 1)}%`),
        ...l.found.map((x) => h('p', { class: 'line' }, h('span', null, `${cap(x.name)} ${size(x)}`, h('small', null, `${x.strength} link`)), h('b', { class: x.effect >= 0 ? 'up' : 'down' }, `${x.effect >= 0 ? 'up' : 'down'} ${f(Math.abs(x.effect), 1)}%`))),
        h('p', { class: 'note' }, `Averages over ${l.weeks} weeks. ${cap(l.market)} explains about ${l.market_share}% of its weekly moves.${l.found.length ? ' The other figures are on top of that.' : ''}${l.none.length ? ` No clear link with ${l.none.join(', ')}.` : ''}`));
    }
    if (last) {
      const first = c.accounts[0];
      const q = c.quarter, cash = (v: number) => `${v < 0 ? 'Loss of ' : ''}${Math.abs(v) >= 1e12 ? `${f(Math.abs(v) / 1e12, 2)} trillion` : Math.abs(v) >= 1e9 ? `${f(Math.abs(v) / 1e9, 1)} billion` : `${f(Math.abs(v) / 1e6)} million`} ${q?.currency ?? ''}`.trim(), month = (v: string) => new Date(`${v}T12:00Z`).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' });
      section('The business in numbers', q ? line(`Profit, quarter to ${month(q.to)}`, cash(q.profit)) : null, q && q.year_ago !== null ? line('Same quarter a year before', cash(q.year_ago)) : null, line(`Sales, ${year(last)[0].toLowerCase()}${year(last).slice(1)}`, money(last.OperatingRevenue)), first !== last ? line(`Sales, ${year(first)[0].toLowerCase()}${year(first).slice(1)}`, money(first.OperatingRevenue)) : null,
        line(`${(last.NetIncome ?? 0) < 0 ? 'Loss' : 'Profit'}, ${year(last)[0].toLowerCase()}${year(last).slice(1)}`, money(last.NetIncome === undefined ? undefined : Math.abs(last.NetIncome))), first !== last ? line(`${(first.NetIncome ?? 0) < 0 ? 'Loss' : 'Profit'}, ${year(first)[0].toLowerCase()}${year(first).slice(1)}`, first.NetIncome === undefined ? null : money(Math.abs(first.NetIncome))) : null,
        line('Spent on sites and equipment', money(last.CapitalExpenditure === undefined ? undefined : -last.CapitalExpenditure)), line('Spent on research', money(last.ResearchAndDevelopment)),
        line('Paid to shareholders in dividends', money(last.CashDividendsPaid === undefined ? undefined : -last.CashDividendsPaid)), line('Debt', money(last.TotalDebt)), line('Cash', money(last.CashAndCashEquivalents)));
    }
    const go = (text: string, site: string) => h('button', { class: 'go', onClick: () => { window.dispatchEvent(new CustomEvent('atlas:open-marker', { detail: `site-${site}` })); } }, text);
    section('Happening near its sites', ...c.nearby.map((x) => h('p', { class: 'line' }, go(x.site, x.id), h('b', null, `${f(x.count)} ${x.kind.replace(/^(\w+)( event)?/, (_, a, b) => (x.count === 1 ? `${a}${b ?? ''}` : `${a}${b ?? ''}s`))} within ${x.within_km} km`))));
    if (c.sites.length) section(`Its sites on the globe (${c.sites.length})`, ...c.sites.slice(0, 10).map((x) => h('p', { class: 'line' }, go(x.name, x.id), h('b', null, x.kind))), c.sites.length > 10 ? h('p', { class: 'note' }, `And ${c.sites.length - 10} more, shown as company sites on the globe.`) : null);
    section('Latest headlines', ...c.news.map((x) => h('p', { class: 'line' }, h('span', null, h('a', { href: sanitizeURL(x.url), target: '_blank', rel: 'noopener noreferrer' }, x.title), h('small', null, x.by)), h('b', null, when(x.at)?.split(',')[0] ?? ''))));
  }

  private twoYears(v: number[]): HTMLElement {
    const lo = Math.min(...v), hi = Math.max(...v), at = (x: number, i: number) => `${((i / (v.length - 1)) * 100).toFixed(2)} ${(52 - ((x - lo) / (hi - lo || 1)) * 48).toFixed(2)}`;
    const line = v.map((x, i) => `${i ? 'L' : 'M'}${at(x, i)}`).join(''), change = (v.at(-1)! / v[0] - 1) * 100;
    const figure = h('figure', { class: 'chart price' }), svg = document.createElement('div');
    svg.innerHTML = `<svg viewBox="0 0 100 56" preserveAspectRatio="none" role="img" aria-label="Share price over two years"><path class="area" d="${line}L100 56L0 56Z"/><path class="line" d="${line}"/></svg>`;
    figure.append(svg, h('figcaption', null, h('span', null, 'Share price, two years'), h('span', null, `${change >= 0 ? 'Up' : 'Down'} ${f(Math.abs(change))}%`)));
    return figure;
  }

  async openCountry(iso: string, name: string): Promise<void> {
    const id = `country-${iso}`;
    this.open_ = id;
    this.el.classList.add('open');
    this.show('Country', name, 'Putting this file together…', [], null, '');
    let c: CountryData | null = null;
    try {
      const r = await fetch(`/api/intel/country/${iso}`);
      if (r.ok) c = await r.json();
    } catch { /* handled below */ }
    if (this.open_ !== id) return;
    if (!c) return this.show('Country', name, 'This file couldn’t be opened. Check that the data server is running.', [], null, '');
    const p = c.ports, against = (a: number, b: number) => `${f(a)}, against ${f(b)} a year ago`, day = (v: string) => when(`${v.slice(0, 10)}T00:00Z`)?.split(',')[0] ?? '';
    this.show('Country', c.name, null, [
      ['UK travel advice', c.uk_advice ? `${c.uk_advice.alerts.length ? c.uk_advice.alerts.join('; ') : 'No warning against travel'}, updated ${day(c.uk_advice.updated)}` : null],
      ['US travel advice', c.advice ? `Level ${c.advice.level} of 4, updated ${day(c.advice.updated)}` : null],
      ['Fighting recorded', c.conflict.to ? (c.conflict.events ? `${f(c.conflict.events)} events and ${f(c.conflict.deaths)} deaths in the 30 days to ${day(c.conflict.to)}` : `None in the 30 days to ${day(c.conflict.to)}`) : null],
      ['Deaths forecast', c.forecast ? (c.forecast.deaths < 1 ? 'Fewer than 1 a month in fighting' : `About ${f(c.forecast.deaths)} a month in fighting`) : null],
      ['Ship visits to ports', p ? `${against(p.ships, p.ships_year_ago)} (${p.days} days)` : null],
      ['Tanker visits', p && (p.tankers || p.tankers_year_ago) ? against(p.tankers, p.tankers_year_ago) : null],
      ['Growth', c.economy?.growth !== undefined ? `${f(c.economy.growth, 1)}% in ${c.economy.year}${c.economy.growth_next !== undefined ? `, ${f(c.economy.growth_next, 1)}% expected next year` : ''}` : null],
      ['Inflation', c.economy?.inflation !== undefined ? `${f(c.economy.inflation, 1)}% in ${c.economy.year}` : null],
      ['Government debt', c.economy?.debt !== undefined ? `${f(c.economy.debt)}% of the economy` : null],
      ['Stock market', c.market ? `${c.market.name}, ${c.market.week >= 0 ? 'up' : 'down'} ${f(Math.abs(c.market.week), 1)}% this week` : null],
      ['Currency', c.currency ? `${f(c.currency.price, 2)} ${c.currency.code} to the US dollar, ${c.currency.month > 0 ? 'weaker' : 'stronger'} by ${f(Math.abs((100 / (100 + c.currency.month) - 1) * 100), 1)}% this month` : null],
      ['Food crisis level', c.hunger ? `${c.hunger.name} (${c.hunger.phase} of 5) in the worst areas, ${day(c.hunger.date)}` : null],
      ['Fled abroad', c.refugees && c.refugees.abroad > 1000 ? `${f(c.refugees.abroad)} people` : null],
      ['Displaced inside', c.refugees && c.refugees.inside > 1000 ? `${f(c.refugees.inside)} people` : null],
      ['Newly displaced', Object.keys(c.displaced).length ? `${Object.entries(c.displaced).map(([k, v]) => `${f(v)} by ${k.toLowerCase()}`).join(', ')}, last 30 days` : null],
      ['Ransomware', c.ransomware ? `${f(c.ransomware.claims)} claimed attacks since ${day(c.ransomware.from)}` : null],
      ['Websites blocked', c.blocked ? `${f(c.blocked.blocked, 1)}% of volunteers’ tests` : null],
    ], null, 'World Bank, OECD, Geopolitical Risk Index, US State Department, UCDP, VIEWS, IMF PortWatch, OONI, adsb.lol, UN Comtrade, Polymarket, US Treasury, UK Foreign Office, IMF, UNHCR, IDMC, FEWS NET, Wikipedia, Yahoo Finance, WRI, ransomware.live');
    const link = (text: string, url: string) => h('a', { href: sanitizeURL(url), target: '_blank', rel: 'noopener noreferrer' }, text);
    const section = (title: string, rows: (HTMLElement | null)[]) => {
      const shown = rows.filter((r): r is HTMLElement => !!r);
      if (shown.length) this.el.insertBefore(h('section', null, h('h3', null, title), ...shown), this.el.querySelector('footer'));
    };
    const line = (left: string, right: string) => h('p', { class: 'line' }, h('span', null, left), h('b', null, right));
    section(`Military aircraft within ${c.aircraft.within_km} km now`, c.aircraft.count
      ? c.aircraft.near.slice(0, 6).map((a) => line(`${a.callsign ?? a.registration ?? 'No callsign'}${a.type ? `, ${MILITARY_TYPES[a.type] ?? a.type}` : ''}`, `${f(a.km)} km`))
      : [h('p', null, 'None broadcasting. Many switch their signal off.')]);
    const x = c.depends, month = (v: string) => new Date(`${v}T12:00Z`).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' });
    if (x) section('What its economy leans on', ([
      [x.energy && x.energy[0] < 0 ? 'Exports more energy than it uses at home' : 'Energy that has to be imported', x.energy ? (x.energy[0] < 0 ? `by ${f(-x.energy[0])}%, ${x.energy[1]}` : `${f(x.energy[0])}%, ${x.energy[1]}`) : null],
      ['Trade, against the size of the economy', x.trade ? `${f(x.trade[0])}%, ${x.trade[1]}` : null],
      ['Money sent home by workers abroad', x.remittances && x.remittances[0] >= 1 ? `${f(x.remittances[0], 1)}% of the economy, ${x.remittances[1]}` : null],
      ['Imports its reserves could pay for', x.reserves ? `${f(x.reserves[0], 1)} months, ${x.reserves[1]}` : null],
      ['Short-term interest rate', x.rate ? `${f(x.rate[0], 2)}%, against ${f(x.rate[2], 2)}% a year before (${month(x.rate[1])})` : null],
      ['Conflict risk in the news', x.risk ? `Higher than in ${x.risk[0]}% of the last 10 years’ months (${month(x.risk[1])})` : null],
    ] as Row[]).map(([k, v]) => (v ? h('p', { class: 'line wide' }, h('span', null, k), h('b', null, v)) : null)));
    section('Coming elections', c.elections.map((e) => line(e.what, day(e.date))));
    section('Deadliest recent events', c.conflict.worst.filter((e) => e.deaths > 0).map((e) => line(`${e.place}, ${day(e.date)}`, `${f(e.deaths)} ${e.deaths === 1 ? 'death' : 'deaths'}`)));
    const slot = h('section', null, h('h3', null, 'Who it trades with'), h('p', { class: 'note' }, 'Looking this up. The free trade service is slow.'));
    this.el.insertBefore(slot, this.el.querySelector('footer'));
    void this.fillTrade(id, iso, slot);
    section('What people are betting', c.odds.map((o) => h('p', { class: 'line' }, link(o.question, o.url), h('b', null, `${Math.round(o.chance)}%`))));
    section('US sanctions notices', c.sanctions.map((x) => h('p', { class: 'line' }, link(x.title, x.url), h('b', null, day(x.date)))));
    section('Biggest power stations', c.power.map((x) => line(`${x.name}, ${x.fuel.toLowerCase()}`, `${f(x.mw)} MW`)));
    section('Longest border waits, US side', c.borders.filter((b) => b.cars || b.lorries).map((b) => line([b.port, b.crossing].filter(Boolean).join(', '), `${f(Math.max(b.cars ?? 0, b.lorries ?? 0))} min`)));
    section('Listed companies with sites here', c.companies.map(([company, symbol]) => this.share(company, symbol)).slice(0, 8));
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
