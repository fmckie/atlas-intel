// ============================================================================
// Atlas Intel — Entry point: turns feeds into objects, and connects the parts
// ============================================================================

import '@/styles/atlas.css';
import '@/styles/target.css';
import './styles/panels.css';
import './styles/briefing.css';
import './styles/stage.css';
import { App } from '@/App';
import { BriefPanel } from '@/components/BriefPanel';
import { ChokepointPanel } from '@/components/ChokepointPanel';
import { EconomyPanel } from '@/components/EconomyPanel';
import { FeedsPanel } from '@/components/FeedsPanel';
import { LivePage } from '@/components/LivePage';
import { MarketsPanel } from '@/components/MarketsPanel';
import { BriefingPanel } from '@/components/BriefingPanel';
import { BriefingStage } from '@/components/BriefingStage';
import { Beams } from '@/hud/Beams';
import { ConflictsPanel } from '@/components/ConflictsPanel';
import { OddsPanel } from '@/components/OddsPanel';
import { ScorePanel } from '@/components/ScorePanel';
import { SituationPanel } from '@/components/SituationPanel';
import { livePanels } from '@/components/LivePanels';
import { MapContainer } from '@/components/MapContainer';
import { StocksPanel } from '@/components/StocksPanel';
import { TargetFile } from '@/components/TargetFile';
import type { Cable } from '@/globe/CableLayer';
import type { Mark } from '@/globe/MarkLayer';
import { Hud } from '@/hud/Hud';
import { Search } from '@/hud/Search';
import { followed, IRAN } from '@/services/situations';
import { dataBridge } from '@/services/data-bridge';
import { live } from '@/services/live-updates';
import { Tour } from '@/tour';
import type { MapMarker, MarkerKind } from '@/types/index';
import { countryInfo, countryMiddle } from '@/utils/places';

type Rec = Record<string, unknown>;
const num = (v: unknown) => (typeof v === 'number' ? v : 0);
/** A date we can't read counts as old, never as happening now. */
const time = (v: unknown) => (typeof v === 'number' ? (v > 1e12 ? v : v * 1000) : typeof v === 'string' ? new Date(v).getTime() || 1 : 1);
const rows = (d: Rec, k: string) => (((d[k] as Rec)?.rows ?? d[k] ?? []) as Rec[]);
const people = (v: unknown) => num(v).toLocaleString('en-GB');

function make(kind: MarkerKind, id: string, d: Rec, label: string, timestamp?: number): MapMarker {
  return { id, kind, label, lat: num(d.lat), lng: num(d.lon ?? d.lng), timestamp, data: d };
}

/** How each feed becomes objects on the globe. Rows without a position are never placed. */
const OBJECTS: Record<string, (d: Rec) => MapMarker[]> = {
  vessels: (d) => rows(d, 'vessels').map((v) => make('vessel', `vessel-${v.mmsi}`, v, String(v.name ?? `Ship ${v.mmsi}`), time(v.last_seen))),
  flights: (d) => rows(d, 'aircraft').map((a) => make('flight', `flight-${a.icao24}`, a, String(a.callsign || a.icao24), time(d.lastUpdate))),
  earthquakes: (d) => rows(d, 'earthquakes').map((q) => make('earthquake', `eq-${q.id}`, q, `Magnitude ${num(q.magnitude).toFixed(1)}, ${q.place ?? 'place unknown'}`, time(q.time))),
  wildfires: (d) => rows(d, 'fires').map((f) => make('fire', `fire-${f.lat}-${f.lon}`, f, `Fire, ${Math.round(num(f.frp))} megawatts`, time(f.detected))),
  military_watch: (d) => {
    const fleet = d.fleet as Rec, gps = d.gps as Rec;
    return [
      ...rows(d, 'aircraft').map((a) => make('flight', `flight-${a.icao24}`, a, `${a.callsign ?? a.registration ?? 'Unnamed'}, military`, time((d.aircraft as Rec)?.fetched))),
      ...rows(d, 'fleet').filter((g) => g.lat !== null).map((g) => make('navy', `navy-${g.area}`, { ...g, published: fleet.published, url: fleet.url }, `US Navy, ${g.area}: ${(g.ships as unknown[]).length} ships`)),
      ...rows(d, 'conflict').map((e) => make('conflict', `conflict-${e.id}`, e, `${e.kind}, ${e.place}`)),
      ...rows(d, 'gps').map((g, i) => make('gps-jam', `gps-${i}`, { ...g, date: gps.date }, `GPS interference: ${g.affected} of ${g.aircraft} aircraft`)),
    ];
  },
  ports: (d) => { const p = d.ports as Rec; return rows(d, 'ports').map((r) => make('port', `port-${r.id}`, { ...r, to: p.to, days: p.days }, `${r.name} port`)); },
  company_sites: (d) => rows(d, 'sites').map((r) => make('site', `site-${r.id}`, r, `${r.name}, ${r.company}`)),
  power_stations: (d) => rows(d, 'stations').map((r) => make('power', `power-${r.id}`, { ...r, to: d.to }, `${r.name} power station`)),
  chokepoints: (d) => rows(d, 'chokepoints').map((c) => make('chokepoint', `choke-${c.name}`, c, c.verified ? `${c.name}: at least ${Math.round(num((c.verified as Rec).day))} ships a day` : `${c.name}: ${Math.round(num(c.ships_week))} ships a day`)),
  cyber: (d) => rows(d, 'threats').filter((t) => t.lat).map((t, i) => make('cyber', `cyber-${t.ip ?? i}`, t, `Botnet server, ${t.country ?? 'place unknown'}`)),
  cameras: (d) => [...rows(d, 'london'), ...rows(d, 'finland')].map((c) => make('camera', `camera-${c.id}`, c, String(c.name))),
  places: (d) => [
    ...rows(d, 'displaced').map((r) => make('displaced', `displaced-${r.id}`, r, `${people(r.people)} people displaced, ${r.place}`)),
    ...rows(d, 'volcanoes').map((r) => make('volcano', `volcano-${r.name}`, r, `${r.name} volcano`)),
    ...rows(d, 'airspace').map((r, i) => make('airspace', `airspace-${i}`, r, `${r.kind}, ${r.area}`)),
    ...rows(d, 'launches').map((r) => make('launch', `launch-${r.name}`, r, `Launch: ${r.name}`)),
  ],
};

const app = new App(document.getElementById('app')!), stage = app.stage;
const map = new MapContainer(stage, (text, x, y) => hud?.hover(text, x, y));
map.init();

// Pages, panels and files
const brief = new BriefPanel(stage, (id) => { const m = map.getMarkers().find((x) => x.id === id); if (m) void openFile(m); });
const stocks = new StocksPanel(stage), economy = new EconomyPanel(stage), markets = new MarketsPanel(stage), livePage = new LivePage(stage), conflict = new SituationPanel(stage), conflicts = new ConflictsPanel(stage), score = new ScorePanel(stage), briefing = new BriefingPanel(stage), staged = new BriefingStage(stage, map, new Beams(stage, map.globe)), odds = new OddsPanel(stage);
const file = new TargetFile(stage, (path) => map.globe.drawPath(path), () => map.closeTarget(), () => map.globe.getSatellites().read());
const closePages = () => { brief.close(); stocks.close(); economy.close(); markets.close(); livePage.close(); conflict.close(); conflicts.close(); score.close(); briefing.close(); staged.close(); odds.close(); };
const turnTo = (open: () => void) => { file.close(); closePages(); app.all().forEach((x) => x.close()); open(); };
const page = (p: { open: () => void }) => () => { tour.stop(); turnTo(() => p.open()); };
const openFile = (m: MapMarker): Promise<void> => { closePages(); void file.open(m); return map.open(m); };
const openCountry = (iso: string, name: string) => { tour.stop(); file.close(); void file.openCountry(iso, name); };
[new ChokepointPanel(), ...livePanels()].forEach((p, i) => { p.setPosition(290 + (i % 3) * 60, 74 + (i % 5) * 34); app.register(p); });

const feeds = new FeedsPanel(stage, (id) => map.isLayerOn(id), (id) => map.toggleLayer(id), () => void tour.start());
const tour: Tour = new Tour(stage, map, feeds, {
  marker: (m) => { app.all().forEach((x) => x.close()); void openFile(m); }, brief: () => turnTo(() => brief.open()), economy: () => turnTo(() => economy.open()),
  markets: (id) => turnTo(() => markets.open(id)), company: (symbol, name) => { map.closeTarget(); void file.openStock(symbol, name); }, country: (iso, name) => { map.closeTarget(); void file.openCountry(iso, name); },
  close: () => { file.close(); closePages(); },
});
const pages = [{ name: 'Brief', open: page(brief) }, { name: 'Conflicts', open: page(conflicts) }, { name: 'Odds', open: page(odds) }, { name: 'Markets', open: page(markets) }, { name: 'Stocks', open: page(stocks) }, { name: 'Economy', open: page(economy) }, { name: 'Live', open: page(livePage) }, { name: 'Score', open: page(score) }];
const search = new Search({
  markers: () => map.getMarkers(), satellites: (q) => map.globe.getSatellites().find(q, 4),
  pages: [...pages.map((p) => ({ name: p.name, note: 'Page', go: p.open })), ...app.all().map((p) => ({ name: p.config.title, note: 'Panel', go: () => p.open() })), ...followed().map((c) => ({ name: c.name, note: 'Conflict', go: () => { tour.stop(); turnTo(() => conflict.open(c.id)); } }))],
  open: (m) => { tour.stop(); void openFile(m); }, country: openCountry,
  place: (p) => { tour.stop(); file.close(); closePages(); void map.goTo({ ...p, pitch: p.zoom > 13 ? 60 : 40, bearing: 15 }); },
});
app.build(pages, search);
const hud: Hud | undefined = new Hud(stage, map, () => [brief, stocks, economy, markets, livePage, conflict, conflicts, score, briefing, staged, odds].find((p) => p.isOpen)?.el ?? null, () => (file.isOpen ? file.el : null));

// Feeds → objects
const store = new Map<string, MapMarker[]>();
for (const [source, convert] of Object.entries(OBJECTS)) {
  dataBridge.on(source, (raw) => {
    store.set(source, convert(raw as Rec));
    const military = new Set((store.get('military_watch') ?? []).map((m) => m.id)); // the military feed knows more, so it wins
    map.setMarkers([...store].flatMap(([s, list]) => (s === 'flights' ? list.filter((m) => !military.has(m.id)) : list)));
  });
}
dataBridge.on('sky', (raw) => {
  const d = raw as { satellites?: { fields: string[]; rows: (string | number)[][] }; aurora?: { rows: [number, number, number][] } };
  if (d.satellites) map.globe.getSatellites().set(d.satellites.fields, d.satellites.rows);
  if (d.aurora) map.globe.getSky().setAurora(d.aurora.rows);
});
dataBridge.on('cables', (raw) => map.globe.setCables(rows(raw as Rec, 'cables') as unknown as Cable[]));
dataBridge.on('chokepoints', (raw) => app.setRouteAlerts(rows(raw as Rec, 'chokepoints').filter((r) => r.status !== 'normal').length));
dataBridge.startAll();
live.start();

// Clicks, from the globe, the ground and the files
const listen = <T>(name: string, run: (detail: T) => void) => window.addEventListener(name, ((e: CustomEvent<T>) => run(e.detail)) as EventListener);
listen<MapMarker>('atlas:marker-click', (m) => { tour.stop(); void openFile(m); });
listen<string>('atlas:open-marker', (id) => { const m = map.getMarkers().find((x) => x.id === id); if (m) { tour.stop(); void openFile(m); } });
listen<{ lat: number; lng: number }>('atlas:ground-click', (p) => void countryInfo(p.lat, p.lng).then((c) => { if (c?.iso && !tour.running) openCountry(c.iso, c.name); }));
listen<{ iso: string; name: string }>('atlas:country-file', (c) => openCountry(c.iso, c.name));
listen<{ symbol: string; name: string }>('atlas:stock-file', (s) => { tour.stop(); map.closeTarget(); void file.openStock(s.symbol, s.name); });
listen<string>('atlas:asset-file', (id) => { tour.stop(); map.closeTarget(); app.all().forEach((x) => x.close()); if (!markets.isOpen) closePages(); markets.open(id); });

// Countries marked on the globe for whichever page is open
let marksAsked = 0;
const mark = (found: Promise<(Mark | null)[]>, hub: { lat: number; lng: number } | null, ask: number) => void found.then((all) => {
  if (ask !== marksAsked) return; // something newer was picked
  const marks = all.filter((m): m is Mark => !!m), to = hub ?? marks[0];
  map.globe.setMarks(marks, hub);
  hud?.reframe();
  if (to) void map.flyTo({ lat: to.lat * 0.7, lng: to.lng, alt: map.globe.fitAltitude() });
});
interface Side { iso: string | null; name: string; share: number }
listen<{ sellers: Side[]; buyers: Side[] } | null>('atlas:trade', (t) => {
  const ask = ++marksAsked, all = new Map<string, { name: string; sells: number; buys: number }>();
  if (!t) return map.globe.setMarks([]);
  for (const [side, key] of [[t.sellers, 'sells'], [t.buyers, 'buys']] as const) for (const r of side) if (r.iso) all.set(r.iso, { ...(all.get(r.iso) ?? { name: r.name, sells: 0, buys: 0 }), [key]: r.share });
  const ranked = [...all].sort(([, a], [, b]) => Math.max(b.sells, b.buys) - Math.max(a.sells, a.buys)), note = (v: { sells: number; buys: number }) => [v.sells ? `sells ${Math.round(v.sells)}%` : '', v.buys ? `buys ${Math.round(v.buys)}%` : ''].filter(Boolean).join(', ');
  mark(Promise.all(ranked.map(async ([iso, v]) => { const at = await countryMiddle(iso); return at && { ...at, name: v.name, note: note(v), fill: v.sells, ring: v.buys }; })), null, ask);
});
listen<{ lat: number; lng: number; name: string; from: { name: string; iso: string; outlets: string[] }[] } | null>('atlas:story', (s) => {
  const ask = ++marksAsked;
  if (!s) return map.globe.setMarks([]);
  const place: Mark = { lat: s.lat, lng: s.lng, name: s.name, note: 'in the story', fill: 5, ring: 0, color: '#ffb347' };
  mark(Promise.all([place, ...s.from.filter((r) => r.name !== s.name).map(async (r) => { const at = await countryMiddle(r.iso); return at && { ...at, name: r.name, note: r.outlets.slice(0, 2).join(', '), fill: 0, ring: 2 }; })]), { lat: s.lat, lng: s.lng }, ask);
});
listen<{ id: string; name: string; at: [number, number] | null; attacks: { lat: number; lon: number }[] } | null>('atlas:situation', (s) => {
  const ask = ++marksAsked;
  if (!s) return map.globe.setMarks([]);
  const hits = s.attacks.map((a): Mark => ({ lat: a.lat, lng: a.lon, name: '', note: '', fill: 0.12, ring: 0, color: '#ff8069' }));
  if (s.id !== IRAN) return mark(Promise.resolve([...(s.at ? [{ lat: s.at[0], lng: s.at[1], name: s.name, note: '', fill: 0, ring: 6, color: '#ffb347' } as Mark] : []), ...hits]), null, ask);
  const route = rows(dataBridge.getCached<Rec>('chokepoints') ?? {}, 'chokepoints').find((r) => r.name === 'Strait of Hormuz'), day = num((route?.verified as Rec | undefined)?.day);
  const strait: Mark = { lat: 26.6, lng: 56.3, name: 'Strait of Hormuz', note: day ? `at least ${Math.round(day)} ships a day` : '', fill: 0, ring: 7, color: '#ffb347' };
  mark(Promise.resolve([strait, ...hits]), null, ask);
});
listen<{ name: string; at: [number, number]; loud: boolean }[] | null>('atlas:conflicts', (all) => {
  const ask = ++marksAsked;
  if (!all) return map.globe.setMarks([]);
  mark(Promise.resolve(all.map((c): Mark => ({ lat: c.at[0], lng: c.at[1], name: c.name, note: '', fill: 0, ring: c.loud ? 4 : 2.4, color: c.loud ? '#ff8069' : '#ffb347' }))), null, ask);
});
listen<string | null>('atlas:open-situation', (id) => { tour.stop(); turnTo(() => conflict.open(id ?? IRAN)); });
listen<null>('atlas:open-conflicts', () => page(conflicts)());
// The new layout, unless you've switched back to the old one
const LAYOUT = 'atlas:briefing-layout', layout = () => { try { return localStorage.getItem(LAYOUT); } catch { return null; } };
const startBriefing = (only: string | null, at = 0) => { tour.stop(); turnTo(() => (layout() === 'old' ? briefing : staged).open(only, at)); };
listen<string | null>('atlas:start-briefing', (id) => startBriefing(id));
listen<{ layout: 'old' | 'new'; at: number; only: string | null }>('atlas:briefing-layout', (d) => { try { localStorage.setItem(LAYOUT, d.layout); } catch { /* it lasts until you reload */ } startBriefing(d.only, d.at); });
listen<string>('atlas:open-page', (name) => pages.find((p) => p.name === name)?.open());
listen<string>('atlas:open-odds', (id) => { tour.stop(); turnTo(() => odds.open(id)); });
listen<{ lat: number; lng: number; alt?: number }>('atlas:fly-to', (c) => { const m = map.getMarkers().find((x) => x.kind === 'chokepoint' && x.lat === c.lat && x.lng === c.lng); if (m) void openFile(m); else void map.flyTo(c); });
// Mark the page you're on in the top bar
const open: [string, { isOpen: boolean }][] = [['Brief', brief], ['Brief', briefing], ['Brief', staged], ['Conflicts', conflicts], ['Conflicts', conflict], ['Odds', odds], ['Markets', markets], ['Stocks', stocks], ['Economy', economy], ['Live', livePage], ['Score', score]];
const markPage = () => { const name = open.find(([, p]) => p.isOpen)?.[0]; document.querySelectorAll('.top-bar nav > button').forEach((b) => b.toggleAttribute('aria-current', b.textContent === name)); };
new MutationObserver(markPage).observe(stage, { subtree: true, attributes: true, attributeFilter: ['class'] });
window.addEventListener('keydown', (e) => {
  if (/^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName ?? '')) return;
  if (e.key === 'Escape') tour.stop(); // pages and files close themselves
  if (e.key === '+' || e.key === '=') map.zoomBy(1);
  if (e.key === '-') map.zoomBy(-1);
  if (e.key.toLowerCase() === 'h' && map.ground.active && !e.metaKey && !e.ctrlKey) { map.setMode(map.ground.mode === 'photo' ? 'hologram' : 'photo'); hud?.nameMode(); }
});

(window as unknown as Record<string, unknown>).__atlas = { app, map, file, feeds, brief, stocks, economy, markets, livePage, conflict, conflicts, score, briefing, staged, odds, tour, openFile, search };
