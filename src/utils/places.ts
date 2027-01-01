// ============================================================================
// Atlas Intel — Which country is this point in?
// ============================================================================

type Ring = [number, number][];
interface Country { name: string; iso: string; box: [number, number, number, number]; polygons: Ring[][] }
let countries: Promise<Country[]> | null = null;

async function load(): Promise<Country[]> {
  const data = await (await fetch('/countries.geojson')).json();
  return data.features.map((f: { properties: Record<string, string>; geometry: { type: string; coordinates: unknown } }) => {
    const polygons = (f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates) as Ring[][];
    const box: Country['box'] = [180, 90, -180, -90];
    for (const p of polygons) for (const [x, y] of p[0]) {
      box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], y); box[2] = Math.max(box[2], x); box[3] = Math.max(box[3], y);
    }
    return { name: f.properties.name ?? f.properties.ADMIN ?? 'Unknown', iso: f.properties['ISO3166-1-Alpha-3'] ?? f.properties.ISO_A3 ?? '', box, polygons };
  });
}

const inside = (x: number, y: number, ring: Ring): boolean => {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
};

/** Country name, or null over open water. */
export async function countryAt(lat: number, lng: number): Promise<string | null> {
  return (await countryInfo(lat, lng))?.name ?? null;
}

export async function countryInfo(lat: number, lng: number): Promise<{ name: string; iso: string } | null> {
  try {
    const all = await (countries ??= load());
    return all.find((c) => lng >= c.box[0] && lng <= c.box[2] && lat >= c.box[1] && lat <= c.box[3] &&
      c.polygons.some((p) => inside(lng, lat, p[0]) && !p.slice(1).some((hole) => inside(lng, lat, hole)))) ?? null;
  } catch {
    countries = null;
    return null;
  }
}

/** Every country, for search. */
export async function countryList(): Promise<{ name: string; iso: string }[]> {
  try {
    return (await (countries ??= load())).filter((c) => c.iso).map((c) => ({ name: c.name, iso: c.iso }));
  } catch {
    countries = null;
    return [];
  }
}

/** A country's outline, as rings of longitude and latitude. Specks too small to see are left out. */
export async function countryRings(iso: string): Promise<[number, number][][]> {
  try {
    const c = (await (countries ??= load())).find((x) => x.iso === iso), rings = (c?.polygons ?? []).flat().filter((r) => r.length > 3), size = (r: Ring) => Math.max(...r.map((p) => p[0])) - Math.min(...r.map((p) => p[0])), most = Math.max(...rings.map(size), 0);
    return rings.filter((r) => size(r) > Math.min(0.4, most * 0.5));
  } catch {
    countries = null;
    return [];
  }
}

/** The middle of a country's largest piece of land, for placing a label. */
export async function countryMiddle(iso: string): Promise<{ lat: number; lng: number } | null> {
  try {
    const c = (await (countries ??= load())).find((x) => x.iso === iso);
    if (!c) return null;
    let best = 0, spot: { lat: number; lng: number } | null = null;
    for (const [ring] of c.polygons) {
      let area = 0, x = 0, y = 0;
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const k = ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
        area += k; x += (ring[j][0] + ring[i][0]) * k; y += (ring[j][1] + ring[i][1]) * k;
      }
      if (Math.abs(area) > best) { best = Math.abs(area); spot = { lng: x / (3 * area), lat: y / (3 * area) }; }
    }
    return spot;
  } catch {
    countries = null;
    return null;
  }
}
