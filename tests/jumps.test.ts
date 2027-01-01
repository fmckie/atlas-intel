// Sudden moves in the odds, and the headlines from around then. Run with: npm test
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { around, closest, jumps, type Line } from '../src/services/jumps.ts';

const Q = 900, T = 1_798_800_000;
const line = (...values: number[]): Line => values.map((v, i) => [T + i * Q, v]);
const all = (l: Line) => jumps(l, T, T + 1e6, Q);

test('a lasting fall is one jump, measured over the shortest stretch that holds it', () => {
  const [j, ...rest] = all(line(60, 60, 60, 40, 40, 40, 40, 40));
  assert.equal(rest.length, 0);
  assert.deepEqual([j.before, j.after, j.to - j.from], [60, 40, Q]);
});

test('a blip that comes straight back is not a jump', () => assert.equal(all(line(60, 60, 30, 60, 60, 60, 60)).length, 0));
test('a slow slide is not a jump', () => assert.equal(all(line(...Array.from({ length: 40 }, (_, i) => 60 - i * 0.5))).length, 0));

test('headlines come from around the jump, each outlet’s first, in order', () => {
  const n = (outlet: string, after: number) => ({ title: outlet, url: '', outlet, country: '', published: new Date((T + after) * 1000).toISOString() });
  const found = around([n('Late', 3 * 3600 + Q), n('B', 600), n('A', -3600), n('A', 300), n('Early', -3 * 3600)], { from: T, to: T + Q, before: 60, after: 40 });
  assert.deepEqual(found.map((x) => x.outlet), ['A', 'B']);
  assert.deepEqual(closest(found, { from: T, to: T + Q, before: 60, after: 40 }, 1).map((x) => x.outlet), ['B']); // published during the move
});
