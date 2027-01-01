// ============================================================================
// Atlas Intel — Every conflict Atlas follows, in one shape
// Iran and Hormuz comes from feeds/situations.py, which measures more. The rest
// come from feeds/conflicts.py, whose list changes by itself.
// ============================================================================

import type { View } from '@/components/Timeline';
import { dataBridge } from '@/services/data-bridge';
import { arrive, changes, headline, matters, type Attack, type Bet, type Change, type Dispute, type Finding, type Headline, type Line, type Situation, type Visit } from '@/services/since';

const DAY = 86400, SIX = 6 * 3600;
const sec = (iso: string) => new Date(iso).getTime() / 1000;
type Why = 'news' | 'deadly' | 'bets';

/** One row of conflicts_live.json. */
export interface Conflict {
  id: string; name: string; at: [number, number] | null; auto: boolean; why: Why[]; last: number; since: number; outlets: number; places: number; of: number; busy: number;
  forecast: { deaths: number; before: number } | null; recorded: { deaths: number; from: string; to: string } | null;
  headlines: Headline[]; blocks: Line; disputes: Dispute[]; bets: Bet[]; findings: Finding[]; attacks?: Attack[];
  price?: { name: string; ask: string; unit: string; per: string; why: string; line: Line };
  ships?: { name: string; ask: string; line: [string, number, number][] };
}
export interface Followed { id: string; name: string; at: [number, number] | null; why: Why[]; s: Situation; view: View; c: Conflict | null; fresh: boolean }
export const IRAN = 'iran-hormuz';

type Raw = Partial<Record<keyof Omit<Situation, 'generated_at' | 'price' | 'waters'>, { rows: unknown[] }>> & { generated_at?: string };
const ODDS_GUIDE = 'Each line is the chance that people with money at stake give something of happening. Near 100%, they think it’s almost certain. Near 0%, they think it won’t happen. A shaded part is where people were arguing about a bet’s rules or result.';

function iran(): Followed | null {
  const d = dataBridge.getCached<Raw>('situations');
  if (!d?.bets && !d?.oil) return null;
  const rows = <T>(k: keyof Raw) => ((d[k] as { rows: unknown[] } | undefined)?.rows ?? []) as T[];
  const s: Situation = { generated_at: d.generated_at ?? '', bets: rows('bets'), oil: rows('oil'), attacks: rows('attacks'), crossings: rows('crossings'), verified: rows('verified'), headlines: rows('headlines'), findings: rows('findings'), notes: rows('notes'), disputes: rows('disputes') };
  const blocks = new Map<number, number>(), kept = s.headlines.flatMap((n) => (n.kept ? [n.kept] : []));
  for (const n of s.headlines) { const k = Math.floor(sec(n.published) / SIX) * SIX; blocks.set(k, (blocks.get(k) ?? 0) + 1); }
  const pair = (theme: string, kind: 'k-one' | 'k-two', short: string, of: string) => ({ kind, short, of, bets: s.bets.filter((b) => b.theme === theme) });
  const groups = [pair('us_iran', 'k-one', 'US', 'US and Iran'), pair('israel_iran', 'k-two', 'Israel', 'Israel and Iran')].filter((g) => g.bets.length);
  const view: View = {
    odds: groups.length ? { ask: 'Will the ceasefires hold?', how: 'The chance people give each one of lasting, based on the money they’ve bet. Higher means they’re more confident.', high: 'More likely to hold', low: 'More likely to break', groups,
      guide: 'Each line is the chance that people with money at stake give a ceasefire of lasting to a set date. Near 100%, they expect it to hold. Near 0%, they expect it to break. Every bet has its own rules. The shaded part is where people were arguing about them, and the red cross is where the betting site settled that bet.' } : null,
    price: s.oil.length ? { ask: 'What does a barrel of oil cost?', name: 'Brent crude', unit: '$', per: 'a barrel', line: s.oil, guide: 'Much of the Gulf’s oil leaves through Hormuz, so the price often rises when people fear trouble there. Striped areas are when the market was shut. There was no price then, so there’s no line.' } : null,
    ships: s.crossings.length ? { ask: 'How many goods ships get through Hormuz?', how: 'One bar a day. The bright part is tankers, which carry oil, gas or chemicals.', sure: 'Too low: some ships hide', days: s.crossings, verified: s.verified,
      guide: 'Each bar is one day. Ships that hide their signal are missed, or added once they reappear, so recent days can still change. Look at the pattern over a week, not at one tall or short bar.' } : null,
    attacks: { how: 'Each diamond is one attack in or near the Gulf.', list: s.attacks },
    news: { how: 'Headlines naming Iran or Hormuz, in blocks of six hours.', times: s.headlines.map((n) => sec(n.published)), blocks: [...blocks].sort((a, b) => a[0] - b[0]), began: kept.length ? Math.min(...kept) : 0 },
    disputes: s.disputes ?? [], notes: s.notes ?? [],
  };
  return { id: IRAN, name: 'Iran and Hormuz', at: [26.6, 56.3], why: ['news'], s, view, c: null, fresh: false };
}

function conflict(c: Conflict, generated_at: string, began: number): Followed {
  const kinds = ['k-one', 'k-two'] as const, kept = c.headlines.flatMap((n) => (n.kept ? [n.kept] : []));
  const s: Situation = { generated_at, bets: c.bets, oil: c.price?.line ?? [], attacks: c.attacks ?? [], crossings: [], verified: [], headlines: c.headlines, findings: c.findings, disputes: c.disputes, notes: [], price: c.price && { name: c.price.name, unit: c.price.unit }, waters: 'Red Sea' };
  const view: View = {
    odds: c.bets.length ? { ask: 'What do people betting expect?', how: 'The chance they give each of these, based on the money they’ve bet.', guide: ODDS_GUIDE, high: 'More likely', low: 'Less likely',
      groups: c.bets.slice(0, 2).map((b, i) => ({ kind: kinds[i], short: `${Math.round(b.history[b.history.length - 1]?.[1] ?? 0)}%`, of: b.question, bets: [b] })) } : null,
    price: c.price?.line.length ? { ask: c.price.ask, name: c.price.name, unit: c.price.unit, per: c.price.per, line: c.price.line, guide: `${c.price.why} Many other things move it too. Striped areas are when the market was shut.` } : null,
    ships: c.ships?.line.length ? { ask: c.ships.ask, how: 'One bar a day. The bright part is tankers.', sure: 'Published about a week late', days: c.ships.line, verified: [], guide: 'Each bar is one day, counted from ships’ own signals. The figures come out about once a week, so the newest days are always missing. Look for weeks that are clearly higher or lower, not single days.' } : null,
    attacks: c.attacks ? { how: 'Each diamond is one attack in or near the Red Sea and the Gulf of Aden.', list: c.attacks } : null,
    news: { how: 'Headlines about the fighting, in blocks of six hours.', times: c.headlines.map((n) => sec(n.published)), blocks: c.blocks, began: kept.length ? Math.min(...kept) : 0 },
    disputes: c.disputes, notes: [],
  };
  return { id: c.id, name: c.name, at: c.at, why: c.why, s, view, c, fresh: c.since - began > DAY && Date.now() / 1000 - c.since < 3 * DAY };
}

/** Everything being followed, most covered first. Iran is always there, because its page measures the most. */
export function followed(): Followed[] {
  const d = dataBridge.getCached<{ generated_at: string; situations: { rows: Conflict[] } }>('conflicts'), list = d?.situations?.rows ?? [], began = Math.min(...list.map((c) => c.since)), own = iran();
  return [...(own ? [own] : []), ...list.map((c) => conflict(c, d!.generated_at, began))];
}

// --- When you last looked at each one ---------------------------------------------------------------------------

const key = (id: string) => `atlas:seen:${id}`;
export function saved(id: string): Visit | null { try { return JSON.parse(localStorage.getItem(key(id)) ?? 'null') as Visit | null; } catch { return null; } }
export function keep(id: string, v: Visit): void { try { localStorage.setItem(key(id), JSON.stringify(v)); } catch { /* private window: every visit is a first one */ } }

export const doubted = (s: Situation): boolean => s.findings.some((f) => f.id === 'settled');

/** How much has changed since you last opened one, and the biggest change in a sentence. */
export function waiting(f: Followed): { count: number; first: boolean; top: string; weight: number; id: string } {
  const now = Date.now() / 1000, v = arrive(saved(f.id), now), all: Change[] = changes(f.s, v.base ?? now - DAY, now), big = all.filter((c) => matters(c) && c.id !== 'headlines');
  return { count: big.length, first: !v.base, top: headline(all, v.base ? 'since you last looked' : 'in the last 24 hours', doubted(f.s)), weight: big[0]?.weight ?? 0, id: big[0]?.id ?? '' };
}
