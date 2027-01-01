// ============================================================================
// Atlas Intel — What changed in a situation since a moment in time
// Every figure is compared with its own value at that moment. If Atlas didn't
// have one then, it says so by leaving the figure out, never by guessing.
// ============================================================================

export type Line = [number, number][]; // [seconds since 1970, value], oldest first
export interface Bet { id: string; theme: string; label: string; question: string; by: string; ends: number; traded: number; settled: { at: number; yes: boolean } | null; disputed: boolean; event?: string; url: string; history: Line }
export interface Attack { id: string; at: number; lat: number; lon: number; ship: string; place: string; text: string }
export interface Headline { title: string; url: string; outlet: string; country: string; control: string; published: string; kept?: number }
/** A bet whose result is being argued over. `early`: it had already started when Atlas first saw it. */
export interface Dispute { id: string; event: string; question: string; url: string; from: number; to: number | null; early: boolean }
export interface Note { theme: string; from: number; to: number; title: string; text: string; url: string; by: string }
export interface Verified { from: string; to: string; week: number; day: number; below: number | null; source: string; seen: number }
export interface Finding { id: string; at: number; title: string; text: string; links: { text: string; url: string; by: string }[] }
export interface Situation { generated_at: string; bets: Bet[]; oil: Line; attacks: Attack[]; crossings: [string, number, number, number?][]; verified: Verified[]; headlines: Headline[]; findings: Finding[]; notes?: Note[]; disputes?: Dispute[]; price?: { name: string; unit: string }; waters?: string }
export interface Change { id: string; name: string; before: string | null; after: string; note: string; tone: 'up' | 'down' | 'plain'; weight: number; url?: string }

const DAY = 86400;
const sec = (iso: string) => new Date(iso).getTime() / 1000;
/** A ceasefire holds to a date. Anything else happens by one. */
const named = (b: Bet) => (b.by ? `${b.label} ${b.theme.endsWith('_iran') ? 'to' : 'by'} ${b.by}` : b.label.replace(/\?$/, ''));
const signed = (v: number, digits: number) => `${v > 0 ? '+' : '−'}${Math.abs(v).toFixed(digits)}`;
const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** The last value at or before a moment, or nothing if the line starts later. */
export function valueAt(line: Line, t: number): number | null {
  let found: number | null = null;
  for (const [at, v] of line) { if (at > t) break; found = v; }
  return found;
}

const SMALL = 1; // a weight under this is "little changed"

/** Everything that can be compared, biggest change first. `weight` is how far it moved, where 1 is worth a mention. */
export function changes(s: Situation, since: number, now: number): Change[] {
  const out: Change[] = [];
  const ruled = s.bets.filter((b) => b.settled && b.settled.at > since && b.settled.at <= now);
  for (const b of ruled) {
    const before = valueAt(b.history, since);
    out.push({ id: b.id, name: named(b), before: before === null ? null : `${Math.round(before)}%`, after: b.settled!.yes ? 'Settled yes' : 'Settled no', note: `Bet closed early${b.disputed ? ', and a similar one is in dispute' : ''}`, tone: b.settled!.yes ? 'up' : 'down', weight: 9, url: b.url });
  }
  for (const b of s.bets.filter((x) => !x.settled && x.history.length)) {
    const last = b.history[b.history.length - 1][1], old = valueAt(b.history, since), start = old ?? b.history[0][1], move = last - start;
    const again = s.bets.some((x) => x.settled && x.theme === b.theme && x.by === b.by); // the first one settled early, so a second was opened
    out.push({ id: b.id, name: `${again ? 'New bet: ' : ''}${named(b)}`, before: `${Math.round(start)}%`, after: `${Math.round(last)}%`, note: old === null ? 'Since this bet opened' : Math.abs(move) < 1 ? 'No real change' : `${signed(move, 0)} points`, tone: Math.abs(move) < 1 ? 'plain' : move > 0 ? 'up' : 'down', weight: Math.abs(move) / 5, url: b.url });
  }
  const price = s.oil.at(-1), was = valueAt(s.oil, since);
  if (price && was !== null) {
    const move = (price[1] / was - 1) * 100, shut = now - price[0] > 3 * 3600;
    out.push({ id: 'oil', name: s.price?.name ?? 'Brent oil', before: `${s.price?.unit ?? '$'}${was.toFixed(2)}`, after: `${s.price?.unit ?? '$'}${price[1].toFixed(2)}`, note: price[0] <= since ? 'Hasn’t traded since' : `${Math.abs(move) < 0.05 ? 'No change' : `${signed(move, 1)}%`}${shut ? ', not trading now' : ''}`, tone: Math.abs(move) < 0.05 ? 'plain' : move > 0 ? 'up' : 'down', weight: Math.abs(move) / 1.5 });
  }
  if (s.attacks.length) {
    const fresh = s.attacks.filter((a) => a.at > since && a.at <= now).length, past = s.attacks.filter((a) => a.at > now - 30 * DAY).length / 30, usual = past * ((now - since) / DAY);
    out.push({ id: 'attacks', name: `Attacks on ships in and near the ${s.waters ?? 'Gulf'}`, before: null, after: fresh ? `${fresh} new` : 'None new', note: `About ${past.toFixed(1)} a day over the last month`, tone: fresh > usual ? 'down' : 'plain', weight: fresh ? Math.max(1, fresh / Math.max(usual, 1)) : 0 });
  }
  for (const d of s.disputes ?? []) {
    if (d.from > since && !d.early && !d.to) out.push({ id: `dispute-${d.id}`, name: d.question.replace(/\?$/, ''), before: null, after: 'Now disputed', note: 'People disagree about the result', tone: 'down', weight: 5, url: d.url });
    if (d.to && d.to > since) out.push({ id: `dispute-${d.id}`, name: d.question.replace(/\?$/, ''), before: 'Disputed', after: 'Dispute over', note: '', tone: 'plain', weight: 3, url: d.url });
  }
  const v = s.verified[0];
  if (v && v.seen > since && s.verified[1]) out.push({ id: 'verified', name: 'Ships through Hormuz, verified', before: `${Math.round(s.verified[1].day)} a day`, after: `${Math.round(v.day)} a day`, note: 'New weekly count', tone: v.day > s.verified[1].day ? 'up' : 'down', weight: 2 });
  const days = s.crossings.filter((d) => sec(d[0]) + DAY > since);
  if (days.length && s.crossings.length >= 14) {
    const week = (to: number) => s.crossings.slice(Math.max(0, to - 7), to).reduce((a, d) => a + d[1], 0) / 7, end = s.crossings.length, start = Math.max(7, end - days.length), a = week(start), b = week(end);
    out.push({ id: 'ships', name: 'Goods ships through Hormuz', before: `${Math.round(a)} a day`, after: `${Math.round(b)} a day`, note: 'Average over seven days', tone: Math.round(a) === Math.round(b) ? 'plain' : b > a ? 'up' : 'down', weight: Math.abs(b / Math.max(a, 1) - 1) * 6 });
  }
  const news = s.headlines.filter((x) => sec(x.published) > since);
  if (s.headlines.length) out.push({ id: 'headlines', name: 'Headlines', before: null, after: news.length ? `${news.length} new` : 'None new', note: news.length ? `${sec(s.headlines[s.headlines.length - 1].published) > since + 6 * 3600 ? 'Earlier ones weren’t saved. ' : ''}From ${count(new Set(news.map((x) => x.outlet)).size, 'outlet', 'outlets')} in ${count(new Set(news.map((x) => x.country)).size, 'place', 'places')}` : '', tone: 'plain', weight: news.length ? 1 : 0 });
  return out.sort((a, b) => b.weight - a.weight);
}

export const matters = (c: Change): boolean => c.weight >= SMALL;

/** The biggest change in one sentence. Fixed wording, filled in with the figures. */
export function headline(all: Change[], from: string, doubted = false): string {
  const top = all.find((c) => matters(c) && c.id !== 'headlines');
  const news = all.find((c) => c.id === 'headlines' && c.after !== 'None new');
  if (!top && news && all.length === 1) return `${news.after.replace(' new', '')} new ${news.after === '1 new' ? 'headline' : 'headlines'} ${from}. There are no bets or prices to follow here.`;
  if (!top) return `Nothing big has changed ${from}.`;
  if (top.after === 'Now disputed') return `The result of “${top.name}” is now being argued over.`;
  if (top.after === 'Dispute over') return `The argument over “${top.name}” has ended.`;
  const name = top.name.replace('New bet: ', '');
  const low = name.replace(/^(Ships|Goods|Attacks|Hormuz traffic)/, (w) => (w === 'Hormuz traffic' ? w : w.toLowerCase()));
  if (top.after.startsWith('Settled')) return `The bet on “${name}” was settled as ${top.after.slice(8)}${doubted ? '. Headlines since are about possible new strikes, not confirmed ones' : ''}.`;
  if (top.id === 'attacks') return `${top.after.replace(' new', '')} ${top.after === '1 new' ? 'attack' : 'attacks'} on ships reported ${from}.`;
  if (top.id === 'oil') return `${top.name} ${top.tone === 'up' ? 'rose' : 'fell'} from ${top.before} to ${top.after}.`;
  if (/%$/.test(top.after)) return `The odds of “${name}” ${top.tone === 'up' ? 'rose' : 'fell'} from ${top.before} to ${top.after}.`;
  return `${low[0].toUpperCase()}${low.slice(1)}: ${top.before} to ${top.after}.`;
}

/** When you last looked. A reload or a quick return within half an hour counts as the same visit. */
export interface Visit { base: number | null; last: number }
const SAME_VISIT = 1800;
export function arrive(saved: Visit | null, now: number): Visit {
  if (!saved) return { base: null, last: now };
  return { base: now - saved.last > SAME_VISIT ? saved.last : saved.base, last: now };
}
