// ============================================================================
// Atlas Intel — Satellite positions, worked out away from the main thread
// Uses SGP4, the standard method for these orbits.
// ============================================================================

import { gstime, json2satrec, propagate, type SatRec } from 'satellite.js';

const STEP = 4000; // ms between exact positions; the screen moves smoothly between them
const UNIT = 63.71; // km in one globe unit
let records: (SatRec | null)[] = [];
let before: Float32Array | null = null;
let timer = 0;

/** Every satellite's position over the turning Earth at one moment, in globe units. */
function positions(at: number): Float32Array {
  const when = new Date(at), turn = gstime(when), c = Math.cos(turn), s = Math.sin(turn), out = new Float32Array(records.length * 3);
  records.forEach((r, i) => {
    const p = r && propagate(r, when)?.position;
    if (!p || typeof p === 'boolean' || !Number.isFinite(p.x)) return; // left at the centre, inside the Earth
    out[i * 3] = (-p.x * s + p.y * c) / UNIT;
    out[i * 3 + 1] = p.z / UNIT;
    out[i * 3 + 2] = (p.x * c + p.y * s) / UNIT;
  });
  return out;
}

function step(): void {
  const now = Date.now(), a = before ?? positions(now), b = positions(now + STEP);
  before = b.slice();
  postMessage({ from: now, step: STEP, a, b });
}

onmessage = (e: MessageEvent<{ fields: string[]; rows: (string | number)[][] }>) => {
  const { fields, rows } = e.data;
  records = rows.map((row) => {
    try {
      return json2satrec({ EPHEMERIS_TYPE: 0, CLASSIFICATION_TYPE: 'U', ELEMENT_SET_NO: 999, REV_AT_EPOCH: 0, ...Object.fromEntries(fields.map((f, i) => [f, row[i]])) } as unknown as Parameters<typeof json2satrec>[0]);
    } catch {
      return null;
    }
  });
  before = null;
  clearInterval(timer);
  step();
  timer = setInterval(step, STEP) as unknown as number;
};
