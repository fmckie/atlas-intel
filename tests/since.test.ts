// What changed since you last looked. Run with: npm test
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { arrive, changes, headline, matters, valueAt, type Situation } from '../src/services/since.ts';

const H = 3600, NOW = 1_798_800_000;
const blank = (): Situation => ({ generated_at: '', bets: [], oil: [], attacks: [], crossings: [], verified: [], headlines: [], findings: [] });
const bet = (id: string, history: [number, number][], settled: { at: number; yes: boolean } | null = null) => ({ id, theme: 'us_iran', label: 'Ceasefire holds', question: '', by: '8 January', ends: NOW + 9e5, traded: 1, settled, disputed: false, url: '', history });

test('a value is only known once the line has started', () => {
  assert.equal(valueAt([[10, 1], [20, 2]], 15), 1);
  assert.equal(valueAt([[10, 1]], 5), null);
});

test('an overnight fall in the odds comes first, with both figures', () => {
  const s = { ...blank(), bets: [bet('a', [[NOW - 9 * H, 61], [NOW - H, 26]])], oil: [[NOW - 9 * H, 85], [NOW - H, 85.3]] as [number, number][] };
  const [top] = changes(s, NOW - 8 * H, NOW);
  assert.deepEqual([top.before, top.after, top.tone], ['61%', '26%', 'down']);
  assert.match(headline([top], 'since you last looked'), /fell from 61% to 26%/);
});

test('a bet that opened after your last visit never claims an earlier figure', () => {
  const s = { ...blank(), bets: [bet('a', [[NOW - 2 * H, 50], [NOW - H, 30]])] };
  assert.equal(changes(s, NOW - 8 * H, NOW)[0].note, 'Since this bet opened');
});

test('a settled bet is reported once, and only if it settled since', () => {
  const s = { ...blank(), bets: [bet('a', [[NOW - 9 * H, 61], [NOW - 3 * H, 0]], { at: NOW - 3 * H, yes: false })] };
  assert.equal(changes(s, NOW - 8 * H, NOW)[0].after, 'Settled no');
  assert.equal(changes(s, NOW - H, NOW).length, 0);
});

test('oil that hasn’t traded says so', () => {
  const s = { ...blank(), oil: [[NOW - 30 * H, 90]] as [number, number][] };
  const [c] = changes(s, NOW - 8 * H, NOW);
  assert.equal(c.note, 'Hasn’t traded since');
  assert.equal(matters(c), false);
});

test('nothing big is said plainly', () => {
  const s = { ...blank(), bets: [bet('a', [[NOW - 9 * H, 50], [NOW - H, 51]])] };
  assert.equal(headline(changes(s, NOW - 8 * H, NOW), 'since you last looked'), 'Nothing big has changed since you last looked.');
});

test('a reload keeps the same starting point, and a real gap moves it', () => {
  const first = arrive(null, NOW), reload = arrive({ base: NOW - 9 * H, last: NOW - 60 }, NOW), back = arrive({ base: NOW - 90 * H, last: NOW - 9 * H }, NOW);
  assert.equal(first.base, null);
  assert.equal(reload.base, NOW - 9 * H);
  assert.equal(back.base, NOW - 9 * H);
});

test('a bet that headlines contradict is never passed on as fact', () => {
  const s = { ...blank(), bets: [bet('a', [[NOW - 9 * H, 61], [NOW - 3 * H, 0]], { at: NOW - 3 * H, yes: false }), bet('b', [[NOW - 2 * H, 50], [NOW - H, 30]])] };
  const all = changes(s, NOW - 8 * H, NOW);
  assert.match(headline(all, '', true), /settled as no\. Headlines since are about possible new strikes/);
  assert.equal(all[1].name, 'New bet: Ceasefire holds to 8 January');
});
