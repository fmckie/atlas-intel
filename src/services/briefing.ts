// ============================================================================
// Atlas Intel — The stories in today's briefing, and everything each one claims
// feeds/briefing.py prepares the subjects, the early posts and the two cases.
// The rest is worked out here from the same data as the conflict pages.
// ============================================================================

import { dataBridge } from '@/services/data-bridge';
import { changes, valueAt, type Finding, type Headline, type Line } from '@/services/since';
import { followed, type Followed } from '@/services/situations';
import type { Source } from '@/components/Trace';

const DAY = 86400;
const sec = (iso: string) => new Date(iso).getTime() / 1000;

export interface Early { id: string; at: number; by: string; kind: string; site: string; text: string; url: string; from: string | null; first: { outlet: string; title: string; url: string; at: number } | null; outlets: number }
export interface Question { market: string; ask: string; yes: string; no: string; ends: number; url: string }
export interface Theme { id: string; name: string; outlets: number; before: number | null; sources: string[]; latest?: string[] }
interface Said { text: string; sources: string[] }
interface Case { written: number; model: string; read: number; dropped: number; yes: Said[]; no: Said[]; watch?: Said[] }
export interface Prepared { id: string; question: Question | null; lead?: string | null; themes: Theme[]; early: Early[]; case: Case | null }

/** A reading with its own small picture. `odd` is true only when it's well outside what's normal. */
export interface Gauge { id: string; name: string; value: string; note: string; odd: boolean; draw: { kind: 'line' | 'bars'; points: [number, number][] } | null; sources: Source[]; about: string }
export interface Driver { id: string; name: string; outlets: number; before: number | null; newest: string; by: string; when: number | null; sources: Source[] }
/** The biggest change, drawn large. It's never the question you're about to be asked, because that would give the odds away. */
export interface Hero { value: string; says: string; was: string; tone: 'up' | 'down' | 'plain'; kind: 'odds' | 'line' | 'bars'; points: [number, number][]; sources: Source[] }
export interface Side { text: string; sources: Source[] }
export interface Story { id: string; name: string; at: [number, number] | null; question: Question | null; lead: string; by: string; when: number | null; url?: string; hero: Hero | null; gauges: Gauge[]; drivers: Driver[]; clash: { finding: Finding; sources: Source[] } | null; yes: Side[]; no: Side[]; watch: Side[]; written: Case | null; ai: boolean; headlines: number; outlets: number; weight: number }

const news = (n: Headline): Source => ({ at: sec(n.published), by: n.outlet, where: n.country, text: n.title, url: n.url, kind: 'news' });
/** What Atlas could find out about where an early post came from, in plain words. */
function standing(p: Early): string {
  if (p.from) return `Passing on ${/^(Wall|New|Washington|Financial|Associated)/.test(p.from) ? 'the ' : ''}${p.from}`;
  if (!p.first) return 'Atlas found no similar headline';
  const late = p.first.at - p.at, much = Math.abs(late) < 3600 ? `${Math.max(1, Math.round(Math.abs(late) / 60))} min` : `${Math.round(Math.abs(late) / 3600)} hr`;
  return `${p.first.outlet} had a similar headline ${much} ${late > 0 ? 'later' : 'earlier'}`;
}
const early = (p: Early): Source => ({ at: p.at, by: p.by, where: p.site === 'Bluesky' ? undefined : p.site, text: p.text, url: p.url, kind: 'early', note: standing(p) });
export const loose = (p: Early): boolean => !p.from && !p.first;

/** How far something usually moves in a day, from its own past. */
function usual(line: Line, now: number): number {
  const moves: number[] = [];
  for (let d = 1; d <= 21; d++) { const a = valueAt(line, now - (d + 1) * DAY), b = valueAt(line, now - d * DAY); if (a && b && a !== b) moves.push(Math.abs(b / a - 1)); }
  return moves.length > 4 ? moves.reduce((x, y) => x + y, 0) / moves.length : Infinity;
}

function gauges(f: Followed, p: Prepared, now: number): Gauge[] {
  const s = f.s, out: Gauge[] = [], since = now - DAY;
  const fresh = s.attacks.filter((a) => a.at > since && a.at <= now), month = s.attacks.filter((a) => a.at > now - 30 * DAY).length / 30;
  const perDay = (times: number[]) => Array.from({ length: 7 }, (_, i): [number, number] => { const end = now - (6 - i) * DAY; return [end, times.filter((t) => t > end - DAY && t <= end).length]; });
  if (s.attacks.length) out.push({ id: 'attacks', name: 'Attacks on ships', value: String(fresh.length), note: `usually ${month.toFixed(1)} a day`, odd: fresh.length >= 3 && fresh.length > month * 1.8, draw: { kind: 'bars', points: perDay(s.attacks.map((a) => a.at)) }, about: 'Reported to UKMTO, the UK’s maritime agency.',
    sources: fresh.map((a): Source => ({ at: a.at, by: 'UKMTO', where: a.place, text: a.text, kind: 'data' })) });
  const last = s.oil[s.oil.length - 1], was = valueAt(s.oil, since), unit = s.price?.unit ?? '$', name = s.price?.name ?? 'Brent oil';
  if (last && was) {
    const move = last[1] / was - 1, shut = last[0] <= since;
    out.push({ id: 'price', name, value: `${unit}${last[1].toFixed(2)}`, note: shut ? 'market shut' : Math.abs(move) < 0.0005 ? 'no change' : `${move > 0 ? 'up' : 'down'} ${Math.abs(move * 100).toFixed(1)}%`, odd: !shut && Math.abs(move) > usual(s.oil, now) * 2, draw: { kind: 'line', points: s.oil.filter(([t]) => t > now - 7 * DAY) }, about: 'Hour by hour from Yahoo Finance.',
      sources: [{ at: last[0], by: 'Yahoo Finance', text: shut ? `${name} last traded at ${unit}${last[1].toFixed(2)}. The market has been shut since.` : `${name} went from ${unit}${was.toFixed(2)} to ${unit}${last[1].toFixed(2)}.`, kind: 'data' }] });
  }
  const v = s.verified[0], days = s.crossings.length ? s.crossings : (f.view.ships?.days ?? []);
  if (days.length >= 8) {
    const week = days.slice(-7).reduce((a, d) => a + d[1], 0) / 7, prior = days.slice(-14, -7).reduce((a, d) => a + d[1], 0) / Math.max(days.slice(-14, -7).length, 1);
    out.push({ id: 'ships', name: v ? 'Hormuz ships' : 'Ships passing', value: v ? `${Math.round(v.day)}+ a day` : `${Math.round(week)} a day`, note: v?.below ? `${v.below}% below pre-war` : `${Math.round(prior)} a day the week before`, odd: !v && Math.abs(week / Math.max(prior, 1) - 1) > 0.25, draw: { kind: 'bars', points: days.slice(-14).map((d) => [sec(d[0]), d[1]]) }, about: 'Counted by agencies that watch the strait.',
      sources: [...(v ? [{ at: sec(v.to), by: 'UKMTO', text: `At least ${v.week} ships confirmed in the week to ${new Date(sec(v.to) * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}.`, kind: 'data' } as Source] : []), { at: sec(days[days.length - 1][0]), by: v ? 'hormuz.data-tracking.net' : 'IMF PortWatch', text: `${Math.round(week)} ships a day over the last seven days it covers, from their own signals.`, kind: 'data' }] });
  }
  const late = s.headlines.filter((n) => sec(n.published) > since), outlets = new Map([...late].reverse().map((n) => [n.outlet, n])), blocks = f.view.news.blocks;
  if (late.length) out.push({ id: 'news', name: 'Headlines', value: String(late.length), note: `from ${outlets.size} ${outlets.size === 1 ? 'outlet' : 'outlets'}`, odd: false, about: 'Each outlet’s first headline in the last 24 hours.', sources: [...outlets.values()].map(news),
    draw: { kind: 'bars', points: Array.from({ length: 7 }, (_, i): [number, number] => { const end = now - (6 - i) * DAY; return [end, blocks.filter(([t]) => t > end - DAY && t <= end).reduce((a, b) => a + b[1], 0)]; }) } });
  const open = p.early.filter(loose);
  if (open.length) out.push({ id: 'early', name: 'Early posts', value: String(open.length), note: 'no headline matched', odd: open.length >= 10, draw: { kind: 'bars', points: Array.from({ length: 8 }, (_, i): [number, number] => { const end = now - (7 - i) * 3 * 3600; return [end, open.filter((e) => e.at > end - 3 * 3600 && e.at <= end).length]; }) }, about: 'Posts by people who watch conflicts. Nobody has confirmed them.', sources: open.slice(0, 20).map(early) });
  const c = f.c?.forecast;
  if (c) out.push({ id: 'deaths', name: 'Deaths expected', value: c.deaths.toLocaleString('en-GB'), note: 'a month, from fighting', odd: c.before > 0 && c.deaths > c.before * 1.5, draw: null, about: '', sources: [{ at: null, by: 'VIEWS', text: `Forecasters expect about ${c.deaths.toLocaleString('en-GB')} deaths a month over the next three months. ${c.before ? `Three months ago they expected ${c.before.toLocaleString('en-GB')}.` : ''}`, kind: 'data' }] });
  // The list of what's being reported already shows the headlines, so they give way when there's more to measure
  return (out.length > 4 ? out.filter((g) => g.id !== 'news') : out).slice(0, 4);
}

function hero(f: Followed, asked: string | null, now: number): Hero | null {
  const s = f.s, since = now - DAY, top = changes(s, since, now).find((c) => c.weight >= 1 && c.id !== asked && c.id !== 'headlines' && !c.id.startsWith('dispute')), bet = s.bets.find((b) => b.id === top?.id);
  const cut = (line: Line): Line => { const first = valueAt(line, since), rest = line.filter(([t]) => t > since && t <= now); return first === null ? rest : [[since, first], ...rest]; };
  if (top && bet) {
    const line = cut(bet.history), last = line[line.length - 1]?.[1] ?? 0, was = line[0]?.[1] ?? last, ask = bet.by ? `chance that the ${bet.label} to ${bet.by}` : bet.label;
    return { value: `${last < 1 ? '<1' : last > 99 ? '>99' : Math.round(last)}%`, says: ask, was: `${Math.round(was)}% ${bet.history[0][0] > since ? 'when this bet opened' : 'a day ago'}`, tone: last > was ? 'up' : 'down', kind: 'odds', points: line, sources: [{ at: now, by: 'Polymarket', text: bet.question, url: bet.url, kind: 'data' }] };
  }
  if (top?.id === 'oil') return { value: top.after, says: s.price?.name ?? 'Brent oil', was: `${top.before} a day ago`, tone: top.tone, kind: 'line', points: cut(s.oil), sources: [{ at: s.oil[s.oil.length - 1][0], by: 'Yahoo Finance', text: 'Hour by hour', kind: 'data' }] };
  const late = s.headlines.filter((n) => sec(n.published) > since), by3 = (times: number[]) => Array.from({ length: 8 }, (_, i): [number, number] => { const end = now - (7 - i) * 3 * 3600; return [end, times.filter((t) => t > end - 3 * 3600 && t <= end).length]; });
  if (!late.length) return null;
  const prior = s.headlines.filter((n) => sec(n.published) <= since && sec(n.published) > since - DAY).length;
  return { value: String(late.length), says: `headlines in 24 hours, from ${new Set(late.map((n) => n.outlet)).size} outlets`, was: prior ? `${prior} the day before` : '', tone: 'plain', kind: 'bars', points: by3(late.map((n) => sec(n.published))), sources: [...new Map([...late].reverse().map((n) => [n.outlet, n])).values()].map(news) };
}

// These give away the odds, which the briefing keeps back until you've given your own number
const TELLS = /^(oil-shut|oil-late|alone|jump-)/;

const aiReady = (): boolean => !!dataBridge.getCached<{ model: string | null }>('briefing')?.model;

function build(f: Followed, p: Prepared, now: number): Story {
  const byUrl = new Map(f.s.headlines.map((n) => [n.url, n])), find = (urls: string[]) => urls.flatMap((u) => (byUrl.has(u) ? [news(byUrl.get(u)!)] : [])), sides = (list: Said[] | undefined): Side[] => (list ?? []).map((x) => ({ text: x.text, sources: find(x.sources) })).filter((x) => x.sources.length);
  const told = new Set<string>(); // no headline stands for two subjects
  const drivers = p.themes.slice(0, 4).map((t): Driver => { const src = find(t.sources), newest = find(t.latest ?? [...t.sources].reverse()), last = newest.find((x) => !told.has(x.text)) ?? newest[0]; if (last) told.add(last.text); return { id: t.id, name: t.name, outlets: t.outlets, before: t.before, newest: last?.text ?? '', by: last?.by ?? '', when: last?.at ?? null, sources: src }; }).filter((d) => d.sources.length);
  const finding = f.s.findings.find((x) => !TELLS.test(x.id)), clash = finding ? { finding, sources: finding.links.length ? finding.links.map((l): Source => (byUrl.has(l.url) ? news(byUrl.get(l.url)!) : { at: l.by === 'Polymarket' ? finding.at : null, by: l.by, text: l.text, url: l.url, kind: 'data' })) : [{ at: null, by: 'Atlas', text: finding.text, kind: 'data' } as Source] } : null;
  const head = p.lead ? byUrl.get(p.lead) : undefined, late = f.s.headlines.filter((n) => now - sec(n.published) < DAY), moved = changes(f.s, now - DAY, now).filter((c) => c.weight >= 1);
  const yes = sides(p.case?.yes).slice(0, 2), no = sides(p.case?.no).slice(0, 2), both = yes.length && no.length; // never one side alone
  return {
    id: f.id, name: f.name, at: f.at, question: p.question, hero: hero(f, p.question?.market ?? null, now), url: head?.url, lead: head?.title || drivers[0]?.newest || late[0]?.title || 'Few outlets are covering this', by: head?.outlet || drivers[0]?.by || (drivers[0]?.newest ? '' : late[0]?.outlet ?? ''), when: head ? sec(head.published) : drivers[0]?.when ?? null,
    gauges: gauges(f, p, now), drivers, clash, yes: both ? yes : [], no: both ? no : [], watch: sides(p.case?.watch), written: both ? p.case : null, ai: aiReady(),
    headlines: late.length, outlets: new Set(late.map((n) => n.outlet)).size, weight: moved.reduce((a, c) => a + Math.min(c.weight, 6), 0) + new Set(late.map((n) => n.outlet)).size / 2 + (p.question ? 3 : 0),
  };
}

/** One conflict's evidence, whether or not it's in today's briefing. */
export function storyFor(id: string): Story | null {
  const p = dataBridge.getCached<{ rows: Prepared[] }>('briefing')?.rows?.find((r) => r.id === id), f = followed().find((x) => x.id === id);
  return p && f ? build(f, p, Date.now() / 1000) : null;
}

export const MOST = 5;

/** Up to five stories: what has changed most and is being reported most, with something to give your own view on first. */
export function briefing(): Story[] {
  const d = dataBridge.getCached<{ rows: Prepared[] }>('briefing'), now = Date.now() / 1000;
  if (!d?.rows) return [];
  const ready = new Map(d.rows.map((r) => [r.id, r]));
  return followed().flatMap((f) => (ready.has(f.id) ? [build(f, ready.get(f.id)!, now)] : [])).filter((s) => s.drivers.length || s.gauges.some((g) => g.id === 'deaths')).sort((a, b) => b.weight - a.weight).slice(0, MOST);
}
