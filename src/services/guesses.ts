// Your own percentages: what you've given in the last day, and saving a new one. feeds/score.py keeps them

export interface Given { market: string; mine: number; odds: number; at: number }
const API = '/api/intel/guesses', DAY = 86400;
const given = new Map<string, Given>();

export const guessFor = (market: string | undefined): Given | undefined => (market ? given.get(market) : undefined);

export async function loadGuesses(): Promise<void> {
  const d = await fetch(API).then(async (r) => (await r.json()) as { open?: Given[] }).catch(() => null), now = Date.now() / 1000;
  for (const g of d?.open ?? []) if (now - g.at < DAY) given.set(g.market, g);
}

/** Save one. The market's odds at that moment come back with it. */
export async function giveGuess(market: string, mine: number): Promise<Given> {
  const r = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ market, mine }) }).catch(() => null);
  const d = (await r?.json().catch(() => null)) as (Given & { error?: string }) | null;
  if (!r?.ok || !d) throw new Error(d?.error ?? 'It wasn’t saved. Try again in a minute.');
  given.set(market, d);
  return d;
}
