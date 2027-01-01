// ============================================================================
// Atlas Intel — The sharp moves in a line of odds, and what was being reported
// A jump is a move of eight points or more within two hours that lasted. Each
// gets the headlines from around then. That shows timing, never a cause.
// ============================================================================

export type Line = [number, number][];
export interface Jump { from: number; to: number; before: number; after: number }
export interface News { title: string; url: string; outlet: string; country: string; published: string }

const HOUR = 3600, WITHIN = 2 * HOUR, BIG = 8;

/**
 * Whether it was a real move from one level to another. Over the hour before, the odds had to be nearer where it began,
 * and over the hour after, nearer where it ended. That rules out a blip, both on the way out and on the way back.
 */
function lasted(line: Line, j: Jump): boolean {
  const half = Math.abs(j.after - j.before) / 2, mean = (from: number, to: number) => { const v = line.filter(([t]) => t >= from && t <= to).map((p) => p[1]); return v.length ? v.reduce((a, x) => a + x, 0) / v.length : null; };
  const prior = mean(j.from - HOUR, j.from - 1), next = mean(j.to + 1, j.to + HOUR);
  return (prior === null || Math.abs(prior - j.after) >= half) && (next === null || Math.abs(next - j.before) >= half);
}

/** The biggest jumps in a stretch of time, in time order. They never overlap, and are at least `gap` seconds apart, so each can be read. */
export function jumps(line: Line, from: number, to: number, gap: number, most = 6): Jump[] {
  const found: Jump[] = [];
  for (let i = 1; i < line.length; i++) {
    const [t, v] = line[i];
    if (t < from || t > to) continue;
    let best: Jump | null = null;
    for (let k = i - 1; k >= 0 && t - line[k][0] <= WITHIN; k--) {
      const size = Math.abs(v - line[k][1]);
      if (size >= BIG && (!best || size > Math.abs(best.after - best.before) * 1.1)) best = { from: line[k][0], to: t, before: line[k][1], after: v }; // the shortest stretch that holds nearly all of it
    }
    if (best && lasted(line, best)) found.push(best);
  }
  const kept: Jump[] = [];
  for (const j of found.sort((a, b) => Math.abs(b.after - b.before) - Math.abs(a.after - a.before))) if (kept.length < most && kept.every((k) => Math.abs(k.to - j.to) >= gap && (k.to <= j.from || j.to <= k.from))) kept.push(j);
  return kept.sort((a, b) => a.to - b.to);
}

/** Headlines from two hours before a jump began to an hour after it ended, each outlet's first, in the order they came out. */
export function around(news: News[], j: Jump): News[] {
  const at = (n: News) => new Date(n.published).getTime() / 1000, near = news.filter((n) => at(n) >= j.from - 2 * HOUR && at(n) <= j.to + HOUR).sort((a, b) => at(a) - at(b));
  return [...new Map([...near].reverse().map((n) => [n.outlet, n])).values()].sort((a, b) => at(a) - at(b));
}

/** The few published closest to the move, still in the order they came out. During it counts as no distance at all. */
export function closest(news: News[], j: Jump, most: number): News[] {
  const away = (n: News) => { const t = new Date(n.published).getTime() / 1000; return t < j.from ? j.from - t : t > j.to ? t - j.to : 0; };
  const chosen = new Set([...news].sort((a, b) => away(a) - away(b)).slice(0, most));
  return news.filter((n) => chosen.has(n));
}
