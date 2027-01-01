// ============================================================================
// Atlas Intel — Traffic: what's moving around the streets on screen
// Vehicles glide between two stops, by the clock. Roads are coloured by how busy
// they are, in the cities that publish it. No cars are drawn, because nobody
// publishes where each one is.
// ============================================================================

type Point = [number, number];
interface Raw { id: string; kind: string; line: string; from: string; to: string; towards?: string; start: number; end: number; live: boolean; late: number | null; color: string | null; path: Point[] }
export interface Road { state: 'clear' | 'slow' | 'jam' | 'closed'; name: string; says: string; line?: Point[] | Point[][]; point?: Point }
export interface Around { vehicles: { at: number; vehicles: Raw[]; sources: { name: string; url: string }[] } | null; roads: { at: number; city: string; kind: string; by: string; url: string; roads: Road[] } | null }

const turn = (a: Point, b: Point) => { const y = b[1] - a[1], x = (b[0] - a[0]) * Math.cos((a[1] * Math.PI) / 180); return (Math.atan2(x, y) * 180) / Math.PI; };
const far = (a: Point, b: Point) => Math.hypot((b[0] - a[0]) * Math.cos((a[1] * Math.PI) / 180), b[1] - a[1]);

/** One vehicle between two stops. */
export class Vehicle {
  readonly id: string; readonly kind: string; readonly line: string; readonly from: string; readonly to: string; readonly towards: string | undefined; readonly start: number; readonly end: number; readonly live: boolean; readonly late: number | null; readonly color: string | null;
  private path: Point[];
  private reach: number[] = [0];

  constructor(r: Raw) {
    this.id = r.id; this.kind = r.kind; this.line = r.line; this.from = r.from; this.to = r.to; this.towards = r.towards; this.start = r.start; this.end = r.end; this.live = r.live; this.late = r.late;
    // Very dark line colours vanish against the street
    this.color = r.color && parseInt(r.color.slice(1, 3), 16) + parseInt(r.color.slice(3, 5), 16) + parseInt(r.color.slice(5, 7), 16) > 130 ? r.color : null;
    this.path = r.path.filter((p, i, all) => !i || far(all[i - 1], p) > 1e-6);
    for (let i = 1; i < this.path.length; i++) this.reach.push(this.reach[i - 1] + far(this.path[i - 1], this.path[i]));
  }

  /** Its place part-way along, easing away from one stop and into the next. */
  along(t: number): { lat: number; lng: number; bearing: number } {
    const e = 0.5 * t + 0.5 * t * t * (3 - 2 * t), at = e * this.reach[this.reach.length - 1];
    let i = 1;
    while (i < this.reach.length - 1 && this.reach[i] < at) i++;
    const a = this.path[i - 1], b = this.path[i] ?? a, k = (at - this.reach[i - 1]) / (this.reach[i] - this.reach[i - 1] || 1);
    return { lng: a[0] + (b[0] - a[0]) * k, lat: a[1] + (b[1] - a[1]) * k, bearing: turn(a, b) };
  }

  describe(): string {
    const left = Math.max(Math.round((this.end - Date.now() / 1000) / 60), 0), due = left ? `in ${left} min` : 'now';
    return `${this.kind}${this.line ? ` ${this.line}` : ''}${this.towards ? ` to ${this.towards}` : ''}. Next: ${this.to}, ${due}${this.live ? (this.late && this.late > 1 ? ` (${this.late} min late)` : '') : ', by the timetable'}`;
  }
}

export class Traffic {
  on = true;
  around: Around | null = null;
  vehicles: Vehicle[] = [];
  private spot = '';
  private at = 0;
  private asked = 0;

  constructor(private changed: () => void) {}

  /** Ask again after moving to a new part of the city, or once the last answer is getting old. */
  async look(lat: number, lng: number): Promise<void> {
    const spot = `${Math.floor(lat / 0.03)},${Math.floor(lng / 0.03)}`, old = Date.now() - this.at;
    if (!this.on || document.visibilityState !== 'visible' || (spot === this.spot && old < 75_000)) return;
    this.spot = spot;
    this.at = Date.now();
    const me = ++this.asked, got = await fetch(`/api/intel/traffic?lat=${lat.toFixed(4)}&lng=${lng.toFixed(4)}`).then(async (r) => (r.ok ? ((await r.json()) as Around) : null)).catch(() => null);
    if (me !== this.asked) return;
    if (!got) { this.at = Date.now() - 55_000; return; } // try again in 20 seconds
    this.around = got;
    this.vehicles = (got.vehicles?.vehicles ?? []).filter((v) => v.path.length > 1 && v.end > v.start).map((v) => new Vehicle(v));
    this.changed();
  }

  clear(): void { this.asked++; this.around = null; this.vehicles = []; this.spot = ''; this.changed(); }
}
