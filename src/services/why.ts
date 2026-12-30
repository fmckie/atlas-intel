// ============================================================================
// Atlas Intel — What moved and why. Built by feeds/why.py
// ============================================================================

import { dataBridge } from '@/services/data-bridge';

export interface Headline { title: string; url: string; by: string; at: string }
export interface Reason { cause: string; outlets: string[]; headlines: Headline[] }
export interface Touched { symbol: string; name: string; effect: number; week: number }
export interface Trader { iso: string | null; name: string; share: number }
export interface Asset {
  id: string; name: string; unit: string; price: number; day: number; week: number; quiet: boolean; note: string | null; history: number[]; answer: string;
  why: Reason[]; against: Reason[]; measured?: { text: string; source: string; date: string }[]; companies: Touched[]; sellers: Trader[]; buyers: Trader[]; trade_year: number | null;
}

/** Other parts of Atlas name these prices in their own way. */
const NAMES: Record<string, string> = {
  oil: 'oil', 'Brent oil': 'oil', 'BZ=F': 'oil', 'US natural gas': 'gas_us', 'NG=F': 'gas_us', 'TTF=F': 'gas_eu', gold: 'gold', 'GC=F': 'gold', copper: 'copper', 'HG=F': 'copper', 'ZW=F': 'wheat', 'the US dollar': 'dollar', 'the S&P 500': 'shares',
};

export const assets = (): Asset[] => dataBridge.getCached<{ moves?: { rows: Asset[] } }>('why')?.moves?.rows ?? [];
export const assetNamed = (name: string): Asset | undefined => assets().find((a) => a.id === (NAMES[name] ?? name));
export const openAsset = (id: string): void => { window.dispatchEvent(new CustomEvent('atlas:asset-file', { detail: id })); };
export const signed = (v: number, digits = 1): string => (Math.abs(v) < 0.5 * 10 ** -digits ? (0).toFixed(digits) : `${v > 0 ? '+' : '−'}${Math.abs(v).toFixed(digits)}`);
export const cost = (a: Asset): string => {
  const n = a.price.toLocaleString('en-GB', { minimumFractionDigits: a.price < 1000 ? 2 : 0, maximumFractionDigits: a.price < 1000 ? 2 : 0 }), sign = /^[$€] /.test(a.unit) ? a.unit[0] : '';
  return a.id === 'shares' || a.id === 'dollar' ? n : `${sign}${n} ${sign ? a.unit.slice(2) : a.unit}`;
};

/** A small line of recent prices. */
export function spark(values: number[], height = 40): HTMLElement {
  const lo = Math.min(...values), hi = Math.max(...values), el = document.createElement('div');
  const line = values.map((v, i) => `${i ? 'L' : 'M'}${((i / (values.length - 1)) * 100).toFixed(1)} ${(height - 3 - ((v - lo) / (hi - lo || 1)) * (height - 6)).toFixed(1)}`).join('');
  el.className = 'spark';
  el.innerHTML = `<svg viewBox="0 0 100 ${height}" preserveAspectRatio="none" aria-hidden="true"><path d="${line}"/></svg>`;
  return el;
}
