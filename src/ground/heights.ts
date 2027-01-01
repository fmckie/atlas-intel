// Height of the ground. The map and everything placed on it read the same tiles, so buildings and buses sit on the ground.
// The worldwide set counts tall buildings as hills in some cities. Japan publishes heights of the bare ground, so those are used there.

const Z = 14, tiles = new Map<string, Float32Array | null | Promise<void>>();

const JAPAN = [122, 24, 146, 46];

async function pixels(url: string): Promise<Uint8ClampedArray | null> {
  const r = await fetch(url);
  if (!r.ok) return null;
  const image = await createImageBitmap(await r.blob(), { colorSpaceConversion: 'none' }), g = new OffscreenCanvas(256, 256).getContext('2d', { willReadFrequently: true })!;
  g.drawImage(image, 0, 0);
  return g.getImageData(0, 0, 256, 256).data;
}

/** One map tile of heights, in metres. */
async function heightTile(z: number, x: number, y: number): Promise<Float32Array> {
  const n = 2 ** z, lng = ((x + 0.5) / n) * 360 - 180, lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + 0.5)) / n))) * 180) / Math.PI, out = new Float32Array(65536);
  if (z >= 9 && lng > JAPAN[0] && lng < JAPAN[2] && lat > JAPAN[1] && lat < JAPAN[3]) {
    const d = await pixels(`https://cyberjapandata.gsi.go.jp/xyz/dem_png/${z}/${x}/${y}.png`).catch(() => null);
    if (d) {
      for (let i = 0; i < 65536; i++) { const v = d[i * 4] * 65536 + d[i * 4 + 1] * 256 + d[i * 4 + 2]; out[i] = v === 8388608 ? 0 : (v > 8388608 ? v - 16777216 : v) / 100; }
      return out;
    }
  }
  const d = await pixels(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`);
  if (!d) throw new Error('No heights here');
  for (let i = 0; i < 65536; i++) out[i] = d[i * 4] * 256 + d[i * 4 + 1] + d[i * 4 + 2] / 256 - 32768;
  return out;
}

/** The same tile as a picture, in the form the map reads. */
export async function heightPicture(z: number, x: number, y: number): Promise<ArrayBuffer> {
  const h = await heightTile(z, x, y), canvas = new OffscreenCanvas(256, 256), g = canvas.getContext('2d')!, image = g.createImageData(256, 256);
  for (let i = 0; i < 65536; i++) { const v = h[i] + 32768; image.data[i * 4] = Math.floor(v / 256); image.data[i * 4 + 1] = Math.floor(v % 256); image.data[i * 4 + 2] = Math.floor((v % 1) * 256); image.data[i * 4 + 3] = 255; }
  g.putImageData(image, 0, 0);
  return (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer();
}

function spot(lat: number, lng: number): [string, number, number] {
  const n = 2 ** Z, r = (lat * Math.PI) / 180, x = ((lng + 180) / 360) * n, y = ((1 - Math.asinh(Math.tan(r)) / Math.PI) / 2) * n;
  return [`${Math.floor(x)}/${Math.floor(y)}`, (x % 1) * 256 - 0.5, (y % 1) * 256 - 0.5];
}

async function load(key: string): Promise<void> {
  try {
    const [x, y] = key.split('/').map(Number), out = (await heightTile(Z, x, y)).map((v) => Math.max(v, -20));
    if (tiles.size > 120) tiles.clear();
    tiles.set(key, out);
  } catch { tiles.set(key, null); }
}

/** Metres above the sea, or null while it's still loading. */
export function groundAt(lat: number, lng: number): number | null {
  const [key, x, y] = spot(lat, lng), t = tiles.get(key);
  if (t === undefined) { tiles.set(key, load(key)); return null; }
  if (t === null) return 0;
  if (!(t instanceof Float32Array)) return null;
  const x0 = Math.max(Math.floor(x), 0), y0 = Math.max(Math.floor(y), 0), x1 = Math.min(x0 + 1, 255), y1 = Math.min(y0 + 1, 255), fx = Math.max(x - x0, 0), fy = Math.max(y - y0, 0);
  return (t[y0 * 256 + x0] * (1 - fx) + t[y0 * 256 + x1] * fx) * (1 - fy) + (t[y1 * 256 + x0] * (1 - fx) + t[y1 * 256 + x1] * fx) * fy;
}

/** Have every ground height within a distance ready to read. */
export async function groundReady(lat: number, lng: number, metres: number): Promise<void> {
  const dy = metres / 110_540, dx = dy / Math.cos((lat * Math.PI) / 180), jobs: Promise<void>[] = [];
  for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) { const a = lat + (i / 2) * dy, b = lng + (j / 2) * dx; groundAt(a, b); const t = tiles.get(spot(a, b)[0]); if (t instanceof Promise) jobs.push(t); }
  await Promise.all(jobs);
}
