// ============================================================================
// Atlas Intel — Symbols: one drawing for each kind of thing, used everywhere
// Aircraft and ships are seen from above and turn to face where they're going.
// Everything else is an icon on a badge. Both the globe and the street view use
// these, and so does the list of feeds, which doubles as the key.
// ============================================================================

export type Draw = (g: CanvasRenderingContext2D) => void;
type Rec = Record<string, unknown>;

// --- Icons, on a 24 by 24 grid. s is drawn as a line, f is filled ------------------

const line = (s: string, f = '', width = 1.9): Draw => (g) => {
  g.lineWidth = width; g.lineCap = g.lineJoin = 'round';
  if (f) g.fill(new Path2D(f), 'evenodd');
  if (s) g.stroke(new Path2D(s));
};
const solid = (f: string): Draw => line('', f);
const FLAME = 'M12.4 2.2c.6 3.9 6 6.1 6 11.4a6.4 6.4 0 0 1-12.8 0c0-2.6 1.3-4.1 2.6-5.4.2 1.7.9 2.6 1.9 2.8-.5-3.4.6-6.4 2.3-8.8Z';
const satellite: Draw = (g) => {
  g.save(); g.translate(12, 12); g.rotate(-Math.PI / 4);
  g.fillRect(-2.3, -3.2, 4.6, 6.4);
  for (const side of [-1, 1]) for (const k of [0, 1]) g.fillRect(side > 0 ? 3.4 + k * 3.9 : -6.8 - k * 3.9, -2.7, 3.4, 5.4);
  g.fillRect(-10.6, -0.5, 21.2, 1);
  g.restore();
};
const station: Draw = (g) => {
  g.fillRect(1, 11.3, 22, 1.5); g.fillRect(10.4, 6.6, 3.2, 11); g.fillRect(7.4, 13.6, 9.2, 2.6);
  for (const x of [1, 4.6, 16.6, 20.2]) { g.fillRect(x, 3, 2.8, 7.4); g.fillRect(x, 13.8, 2.8, 7.4); }
};
const nuclear: Draw = (g) => {
  for (let k = 0; k < 3; k++) { const a = -Math.PI / 2 + k * 2.0944 + Math.PI; g.beginPath(); g.arc(12, 12, 9.6, a - 0.52, a + 0.52); g.arc(12, 12, 3.6, a + 0.52, a - 0.52, true); g.closePath(); g.fill(); }
  g.beginPath(); g.arc(12, 12, 2.1, 0, 7); g.fill();
};
const burst: Draw = (g) => { g.beginPath(); for (let i = 0; i < 20; i++) { const a = (i / 20) * Math.PI * 2 - Math.PI / 2, r = i % 2 ? 4.6 : i % 4 ? 8 : 10.8; g.lineTo(12 + Math.cos(a) * r, 12 + Math.sin(a) * r); } g.closePath(); g.fill(); };
const front = (body: string): Draw => solid(`${body} M6.6 7h10.8v5.4H6.6Z M7.4 15.2h2.2v1.7H7.4Z M14.4 15.2h2.2v1.7h-2.2Z`);

export const ICONS: Record<string, Draw> = {
  port: line('M12 8v12.4M8 11.2h8M4.2 13.6c.5 4.2 3.8 6.8 7.8 6.8s7.3-2.6 7.8-6.8M12 3.4a2.3 2.3 0 1 1 0 4.6a2.3 2.3 0 1 1 0-4.6'),
  refinery: line('M2.5 20.5h19M5.2 20V9.5h4V20M13 20V5.5h3.6V20M19.6 20v-6.5M13 10h3.6', 'M7.2 2.5c.3 1.6 2 2.3 2 4a2 2 0 0 1-4 0c0-1.700 1.700-2.300 2-4Z'),
  mine: line('M5 20.5L15.400 8.200M8.500 4.800c5-1.400 9.400 1 11 6.200', '', 2.4),
  factory: solid('M2.500 20.500V10.800l5.200 3V10.800l5.200 3V10.800l4.200 2.400V3.500h4.400v17Z'),
  bolt: solid('M13.800 2L4.800 13.600h5.700L9.300 22L19.200 9.800h-6.200Z'),
  nuclear,
  coal: solid('M4 15.500l3.200-8.700l7.300-2.300l5.700 6l-1.900 7.300l-8.300 2.400Z'),
  gas: solid(FLAME), fire: solid(FLAME),
  oil: solid('M12 2.400c3.200 4.400 6.400 7.900 6.400 11.900a6.400 6.400 0 0 1-12.800 0c0-4 3.200-7.500 6.400-11.900Z'),
  water: line('M2.500 7.500c2.400-2.200 4.300-2.200 6.400 0s4.200 2.200 6.300 0s4-2.200 6.300 0M2.500 12.500c2.400-2.200 4.300-2.200 6.400 0s4.200 2.200 6.300 0s4-2.200 6.300 0M2.500 17.500c2.400-2.200 4.300-2.200 6.400 0s4.200 2.200 6.300 0s4-2.200 6.300 0'),
  sun: line('M12 1.800v2.600M12 19.600v2.600M1.800 12h2.600M19.600 12h2.600M4.800 4.800l1.800 1.800M17.400 17.400l1.800 1.800M19.200 4.800l-1.800 1.800M6.600 17.400l-1.800 1.800', 'M12 7.200a4.800 4.800 0 1 1 0 9.600a4.800 4.800 0 1 1 0-9.600Z'),
  wind: line('M12 10.500V22', 'M12 10.200C10.600 7 10.800 4 12 1.500c1.200 2.500 1.400 5.500 0 8.700ZM12.300 10.400c3.400-.4 6.200.7 8.200 2.800c-2.800.7-5.700.1-8.200-2.800ZM11.700 10.400c-2.500 2.900-5.400 3.500-8.200 2.800c2-2.100 4.800-3.200 8.200-2.800Z', 1.6),
  conflict: burst,
  displaced: solid('M12 3.200a2.900 2.900 0 1 1 0 5.800a2.900 2.900 0 1 1 0-5.800ZM7.400 20.500v-6.300c0-2.500 1.900-4.100 4.600-4.100s4.600 1.600 4.600 4.100v6.300ZM4.600 7a2.100 2.100 0 1 1 0 4.200a2.100 2.100 0 1 1 0-4.200ZM1.600 20.500v-5c0-1.900 1.200-3.100 3.600-3.100l.800.100v8ZM19.400 7a2.100 2.100 0 1 1 0 4.200a2.100 2.100 0 1 1 0-4.200ZM22.400 20.500v-5c0-1.900-1.200-3.100-3.600-3.100l-.8.100v8Z'),
  navy: solid('M1.500 14.500h21l-3.200 5.500H5ZM7 13.500V10h3V7h1.300V3.200h1.400V7H15v3h2.500v3.500ZM18.500 13.500v-1.700h4v1.200h-2v.5ZM2.500 13.500v-1.200h3v1.200Z'),
  chokepoint: line('M3.500 3c5.600 2.700 5.600 6 5.600 9s0 6.300-5.600 9M20.500 3c-5.600 2.700-5.600 6-5.600 9s0 6.300 5.600 9M12 7v10', 'M12 2.800l2 3.600h-4ZM12 21.200l2-3.600h-4Z'),
  camera: solid('M2 7.300h12.600v9.800H2ZM15.800 11L22 7.600v9.200l-6.200-3.400Z'),
  cyber: solid('M3.500 4h17v6.800h-17ZM6 6.400v2h2v-2ZM10 6.700v1.400h8V6.700ZM3.500 13.200h17V20h-17ZM6 15.600v2h2v-2ZM10 15.900v1.400h8v-1.400Z'),
  volcano: line('M12 6.200V2.500M8.300 6.400L6.700 3.600M15.700 6.400l1.600-2.800', 'M1.800 20.500L8.800 9h1.700l1.500 1.800L13.500 9h1.700l7 11.500Z'),
  launch: solid('M12 1.500c3.200 2.700 4.300 6.300 4.300 10V16.500H7.700v-5c0-3.700 1.100-7.300 4.300-10ZM12 7.200a1.900 1.900 0 1 0 0 3.800a1.900 1.900 0 1 0 0-3.800ZM6.600 12l-3.400 5.800h3.400ZM17.400 12l3.400 5.800h-3.400ZM9.800 17.700h4.400L12 22.500Z'),
  airspace: line('M12 3a9 9 0 1 1 0 18a9 9 0 1 1 0-18M5.700 5.700l12.600 12.600', '', 2.3),
  'gps-jam': line('M12 21.500c-4.400-5.200-6.600-8-6.600-11.500a6.600 6.600 0 0 1 13.200 0c0 3.500-2.200 6.300-6.600 11.500ZM3.500 3.500l17 17.500'),
  earthquake: line('M1.500 12.500h3.700L7.700 6l4.200 14L15.400 5l2.300 7.500h4.800', '', 2.1),
  satellite, station,
  Bus: front('M4.500 5.800c0-2 1.500-3 3.500-3h8c2 0 3.500 1 3.500 3v12.700h-1.600v2h-2.600v-2H8.700v2H6.100v-2H4.500Z'), Coach: front('M4.500 5.800c0-2 1.500-3 3.500-3h8c2 0 3.500 1 3.500 3v12.700h-1.600v2h-2.600v-2H8.700v2H6.100v-2H4.500Z'),
  Tram: front('M5 6.800c0-1.600 1.200-2.600 3-2.600h3.200V2.600H8.500V1h7v1.600h-2.700v1.600H16c1.800 0 3 1 3 2.600v11.700H5ZM7.500 19.600h9l1.500 2.900H6Z'),
  Train: front('M5 6.500c0-2.500 2.500-4 7-4s7 1.500 7 4v9.300c0 1.800-1.200 2.900-3 2.900H8c-1.800 0-3-1.100-3-2.900ZM8.400 19.400h7.200l2 3.100H6.400Z'), Underground: front('M5 6.500c0-2.500 2.500-4 7-4s7 1.500 7 4v9.300c0 1.800-1.200 2.900-3 2.900H8c-1.800 0-3-1.100-3-2.900ZM8.400 19.400h7.200l2 3.100H6.400Z'),
  Ferry: solid('M2 14.500h20l-3 5.800H5ZM5 13.300V9h14v4.300ZM8 7.800V4.500h8v3.300Z'),
};
ICONS.Funicular = ICONS['Cable car'] = ICONS.Tram;

const SITE: Record<string, string> = { Refinery: 'refinery', Mine: 'mine', 'Power station': 'bolt', Factory: 'factory' };
const FUEL: Record<string, string> = { Nuclear: 'nuclear', Coal: 'coal', Gas: 'gas', Oil: 'oil', Hydro: 'water', Solar: 'sun', Wind: 'wind' };
/** Which icon a thing gets. */
export const iconOf = (kind: string, d: Rec): string => (kind === 'site' ? SITE[String(d.kind)] ?? 'factory' : kind === 'power' ? FUEL[String(d.fuel)] ?? 'bolt' : kind in ICONS ? kind : 'port');

// --- Aircraft and ships from above, nose up, on a 128 by 128 grid. Greys are tinted later -----

const shape = (g: CanvasRenderingContext2D, fill: string, points: [number, number][], mirror = true) => {
  const all = mirror ? [...points, ...[...points].reverse().map(([x, y]) => [-x, y] as [number, number])] : points;
  g.beginPath(); all.forEach(([x, y]) => g.lineTo(64 + x, y)); g.closePath(); g.fillStyle = fill; g.fill();
};
const box = (g: CanvasRenderingContext2D, fill: string, x: number, y: number, w: number, tall: number, r = 0) => { g.beginPath(); g.roundRect(64 + x, y, w, tall, r); g.fillStyle = fill; g.fill(); };
const body = (g: CanvasRenderingContext2D, half: number) => { const f = g.createLinearGradient(64 - half, 0, 64 + half, 0); f.addColorStop(0, '#9a9a9a'); f.addColorStop(0.42, '#fff'); f.addColorStop(0.62, '#fff'); f.addColorStop(1, '#8c8c8c'); return f as unknown as string; };

const airliner: Draw = (g) => {
  for (const x of [-25, 19]) box(g, '#7b7b7b', x, 45, 6, 14, 3);
  shape(g, '#d2d2d2', [[4, 46], [60, 79], [60, 86], [4, 70]]);
  shape(g, '#b9b9b9', [[4, 104], [22, 116], [22, 121], [3, 117]]);
  shape(g, body(g, 7), [[0, 3], [3.4, 7], [6, 15], [6.600, 26], [6.400, 84], [4, 108], [1, 124]]);
  box(g, '#4d5860', -3.4, 11, 6.800, 3, 1); box(g, '#8f8f8f', -0.900, 102, 1.800, 21, 0.900);
};
const heavy: Draw = (g) => { // four engines, high wing: most military transports and tankers
  for (const x of [-42, -24, 19, 37]) box(g, '#707070', x, x < -30 || x > 30 ? 53 : 44, 5, 15, 2.500);
  shape(g, '#cfcfcf', [[5, 44], [61, 68], [61, 76], [5, 66]]);
  shape(g, '#b5b5b5', [[3, 108], [27, 117], [27, 123], [3, 120]]);
  shape(g, body(g, 9), [[0, 4], [5, 8], [8, 17], [8.600, 30], [8.600, 82], [5, 106], [1.500, 124]]);
  box(g, '#4d5860', -5, 11, 10, 4, 1.500);
};
const fighter: Draw = (g) => {
  shape(g, '#bdbdbd', [[5, 48], [42, 88], [42, 94], [6, 92]]);
  shape(g, '#a6a6a6', [[5, 96], [24, 114], [24, 119], [5, 112]]);
  shape(g, body(g, 7), [[0, 2], [2.600, 16], [5, 34], [7.500, 52], [7.500, 104], [5, 118]]);
  shape(g, '#4d5860', [[0, 22], [2.800, 30], [2.800, 42], [0, 47]]);
};
const light: Draw = (g) => { // small, straight wings and a propeller
  shape(g, '#d5d5d5', [[4, 36], [58, 39], [58, 51], [4, 54]]);
  shape(g, '#bcbcbc', [[3, 104], [20, 106], [20, 114], [3, 114]]);
  shape(g, body(g, 6.500), [[0, 10], [5, 14], [6.500, 30], [6.500, 56], [3, 104], [1, 118]]);
  box(g, '#8a8a8a', -17, 7, 34, 2.600, 1.300); box(g, '#4d5860', -4, 29, 8, 6, 1.500);
};
const helicopter: Draw = (g) => {
  g.save(); g.translate(64, 46); g.globalAlpha = 0.28; g.fillStyle = '#fff'; g.beginPath(); g.arc(0, 0, 44, 0, 7); g.fill(); g.globalAlpha = 1;
  for (const a of [0.500, 2.070, 3.640, 5.210]) { g.save(); g.rotate(a); g.fillStyle = '#e6e6e6'; g.fillRect(-1.700, 0, 3.400, 45); g.restore(); }
  g.restore();
  shape(g, body(g, 11), [[0, 14], [7, 19], [11, 33], [10, 56], [4, 68], [2.600, 112], [0, 116]]);
  shape(g, '#4d5860', [[0, 17], [6, 22], [7, 31], [0, 32]]); box(g, '#9c9c9c', -11, 106, 22, 4, 2); box(g, '#6b6b6b', -4, 42, 8, 8, 4);
};
const glider: Draw = (g) => { shape(g, '#e2e2e2', [[2, 44], [62, 48], [62, 52], [2, 54]]); shape(g, '#c8c8c8', [[2, 108], [14, 109], [14, 113], [2, 114]]); shape(g, body(g, 4), [[0, 22], [3, 30], [3.500, 54], [1.300, 112]]); };

const hull = (g: CanvasRenderingContext2D, half: number, deck: string, stern = 122) => { shape(g, '#5f5f5f', [[0, 3], [half * 0.560, 14], [half * 0.940, 30], [half, 44], [half, stern - 6], [half * 0.800, stern]]); shape(g, deck, [[0, 9], [half * 0.460, 18], [half * 0.780, 32], [half * 0.820, 46], [half * 0.820, stern - 7], [half * 0.640, stern - 4]]); };
const tanker: Draw = (g) => {
  hull(g, 15, '#d0d0d0');
  for (const y of [34, 48, 62, 76]) for (const x of [-9.500, 1]) box(g, '#b2b2b2', x, y, 8.500, 11, 1.500);
  box(g, '#7d7d7d', -1, 20, 2, 70); box(g, '#7d7d7d', -12, 60, 24, 2.400); box(g, '#fff', -12, 97, 24, 13, 1.500); box(g, '#6a6a6a', -3.500, 112, 7, 5, 1);
};
const cargo: Draw = (g) => {
  hull(g, 15, '#a9a9a9');
  const greys = ['#f2f2f2', '#c2c2c2', '#8b8b8b', '#dcdcdc', '#a0a0a0'];
  for (let r = 0; r < 7; r++) for (let c = 0; c < 4; c++) box(g, greys[(r * 3 + c * 2) % 5], -11.600 + c * 5.900, 25 + r * 9.600, 5.400, 8.600, 0.500);
  box(g, '#fff', -12.500, 96, 25, 10, 1.500); box(g, '#6a6a6a', -3, 109, 6, 6, 1);
};
const passenger: Draw = (g) => {
  hull(g, 15, '#e9e9e9');
  shape(g, '#fff', [[0, 20], [7, 29], [9.500, 42], [9.500, 108]]); shape(g, '#c9d3d8', [[0, 27], [5, 34], [5, 40]]);
  for (let y = 46; y < 106; y += 7) for (const x of [-13.800, 11]) box(g, '#ffb36b', x, y, 2.800, 4.600, 1); // lifeboats keep their own colour
  box(g, '#9fb7c2', -5, 52, 10, 16, 3); box(g, '#777', -4, 84, 8, 11, 2);
};
const workboat: Draw = (g) => { shape(g, '#4e4e4e', [[0, 20], [14, 32], [18, 50], [18, 98], [13, 108]]); shape(g, '#b8b8b8', [[0, 27], [10, 37], [13.500, 51], [13.500, 96], [10, 102]]); box(g, '#fff', -9.500, 46, 19, 21, 3); box(g, '#4d5860', -7.500, 49, 15, 5, 1.500); box(g, '#747474', -4, 72, 8, 8, 4); };
const sail: Draw = (g) => { shape(g, '#8a8a8a', [[0, 14], [8, 36], [11, 64], [9, 104], [6, 112]]); shape(g, '#d9c4a3', [[0, 24], [6, 42], [8, 64], [6, 102]]); shape(g, '#fff', [[0, 34], [2, 50], [30, 98], [2, 96]], false); };
const warship: Draw = (g) => {
  shape(g, '#5e5e5e', [[0, 2], [6, 20], [11, 46], [11.500, 112], [9, 122]]); shape(g, '#a8a8a8', [[0, 9], [4, 24], [8.500, 48], [9, 112], [7, 118]]);
  box(g, '#dedede', -6.500, 46, 13, 17, 2); box(g, '#dedede', -5.500, 72, 11, 13, 2); box(g, '#6d6d6d', -3, 27, 6, 7, 3); box(g, '#6d6d6d', -0.900, 18, 1.800, 11); box(g, '#8c8c8c', -7.500, 94, 15, 18, 1);
  g.strokeStyle = '#e8e8e8'; g.lineWidth = 1.200; g.beginPath(); g.arc(64, 103, 5.400, 0, 7); g.stroke();
};
export const CRAFT: Record<string, Draw> = { airliner, heavy, fighter, light, helicopter, glider, tanker, cargo, passenger, workboat, sail, warship };

const HELI = /^(AS|EC|H\d|S\d|UH|CH|MH|AH|NH|B06|B40|B41|B42|B43|B47|A109|A119|A139|A149|A169|A189|R22|R44|R66|MI|KA|EH|LYNX|GAZL|TIGR|V22|H47|H60|H64|BK)/, FIGHTER = /^(F\d|FA|EUFI|RFAL|MIR|SU|MG|M2|J\d|T38|HAWK|A10|AV8|GRIF|JAS|TOR|L39|PC21|TEX2|M346)/, HEAVY = /^(C17|C5|C130|C30J|C27|CN35|C295|A400|K35|KC|E3|E6|E8|IL|AN|B52|B1|P3|A124|K46|VC10|C2|R135)/, LIGHT = /^(C1|C2[0-9]{2}|P28|PA|SR2|DA|BE[2-9]|BE1|M20|TB|RV|PC12|TBM|DHC6)/;
/** Which drawing an aircraft gets: its exact type if it's known, or the size it reports about itself. */
export function craftOf(kind: 'flight' | 'vessel', d: Rec): string {
  const type = String(d.type ?? '').toUpperCase();
  if (kind === 'vessel') return type === 'TANKER' ? 'tanker' : type === 'CARGO SHIP' ? 'cargo' : type === 'PASSENGER SHIP' ? 'passenger' : type === 'SAILING BOAT' ? 'sail' : type === 'MILITARY VESSEL' ? 'warship' : 'workboat';
  if (type) return HELI.test(type) ? 'helicopter' : HEAVY.test(type) ? 'heavy' : FIGHTER.test(type) ? 'fighter' : LIGHT.test(type) ? 'light' : 'airliner';
  return { 2: 'light', 7: 'fighter', 8: 'helicopter', 9: 'glider', 12: 'light' }[Number(d.class)] ?? 'airliner';
}
export const craftColor = (kind: 'flight' | 'vessel', d: Rec): string => (kind === 'flight' ? (d.category === 'military' || d.military ? '#ff6b5e' : '#ffe08a') : { Tanker: '#ff9f6b', 'Passenger ship': '#ffffff', 'Military vessel': '#ff6b5e' }[String(d.type)] ?? '#7fe3ff');

// --- Turning drawings into pictures ------------------------------------------------

const canvas = (w: number, tall = w) => { const c = document.createElement('canvas'); c.width = w; c.height = tall; return c; };
export const ICON_NAMES = Object.keys(ICONS), CRAFT_NAMES = Object.keys(CRAFT), GRID = 8;

/** Every drawing of one kind on a single sheet, so the graphics card needs only one picture. */
export function sheet(of: 'icons' | 'craft'): HTMLCanvasElement {
  const names = of === 'icons' ? ICON_NAMES : CRAFT_NAMES, draw = of === 'icons' ? ICONS : CRAFT, c = canvas(GRID * 128), g = c.getContext('2d')!;
  names.forEach((n, i) => {
    g.save(); g.translate((i % GRID) * 128, Math.floor(i / GRID) * 128);
    if (of === 'icons') { g.translate(16, 16); g.scale(4, 4); } else { g.translate(4, 4); g.scale(0.9375, 0.9375); }
    g.fillStyle = g.strokeStyle = '#fff'; draw[n](g); g.restore();
  });
  return c;
}

/** One coloured picture for the street view: an icon on its badge, or a tinted aircraft or ship with a dark edge. */
export function picture(name: string, color: string, size = 128): ImageData {
  const c = canvas(size), g = c.getContext('2d', { willReadFrequently: true })!, k = size / 128;
  g.scale(k, k);
  if (name in CRAFT) {
    const t = canvas(128), p = t.getContext('2d')!;
    CRAFT[name](p); p.globalCompositeOperation = 'multiply'; p.fillStyle = color; p.fillRect(0, 0, 128, 128);
    p.globalCompositeOperation = 'destination-in'; const m = canvas(128), q = m.getContext('2d')!; CRAFT[name](q); p.drawImage(m, 0, 0);
    g.shadowColor = 'rgba(0,0,0,.85)'; g.shadowBlur = 5 * k; g.drawImage(t, 4, 4, 120, 120); g.shadowBlur = 2 * k; g.drawImage(t, 4, 4, 120, 120);
  } else {
    g.fillStyle = 'rgba(5,11,18,.88)'; g.strokeStyle = color; g.lineWidth = 6; g.beginPath(); g.arc(64, 64, 58, 0, 7); g.fill(); g.stroke();
    g.translate(28, 28); g.scale(3, 3); g.fillStyle = g.strokeStyle = color; (ICONS[name] ?? ICONS.port)(g);
  }
  return g.getImageData(0, 0, size, size);
}

/** A small picture for use in a page. */
export function glyph(name: string, color: string): string {
  const c = canvas(48), g = c.getContext('2d')!;
  g.fillStyle = g.strokeStyle = color;
  if (name in CRAFT) { g.scale(0.375, 0.375); CRAFT[name](g); g.globalCompositeOperation = 'source-atop'; g.globalAlpha = 0.55; g.fillStyle = color; g.fillRect(0, 0, 128, 128); } else { g.scale(2, 2); ICONS[name]?.(g); }
  return c.toDataURL();
}
