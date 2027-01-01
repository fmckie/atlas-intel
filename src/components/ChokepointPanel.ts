// ============================================================================
// Atlas Intel — Chokepoint Panel
// Ships a day through six key routes, against the same week last year.
// ============================================================================

import { Panel } from '@/components/Panel';
import { dataBridge } from '@/services/data-bridge';
import { h, replaceChildren } from '@/utils/dom-utils';

type Status = 'match' | 'drop_only' | 'drop_news_unknown' | 'still_low' | 'normal';

interface Chokepoint {
  name: string;
  lat: number;
  lon: number;
  as_of: string;
  ships_week: number;
  ships_year_ago: number | null;
  status: Status;
  verified?: { day: number; below: number | null } | null; // counted by UKMTO, where ships hide their signal
}

const LABEL: Record<Status, [string, string]> = {
  match: ['Ships down, news up', 'var(--severity-critical)'],
  drop_only: ['Ships down, no news rise', 'var(--severity-high)'],
  drop_news_unknown: ['Ships down, news not checked', 'var(--severity-high)'],
  still_low: ['Well below last year', 'var(--amber)'],
  normal: ['Normal', 'var(--accent)'],
};

export class ChokepointPanel extends Panel {
  constructor() {
    super({
      id: 'chokepoints',
      title: 'Shipping routes',
      icon: '🚢',
      description: 'Ships a day through six key routes, compared with last year',
      defaultOpen: false,
    });
    this.el.style.width = '370px';
    dataBridge.on('chokepoints', () => this.render());
  }

  protected render(): void {
    const data = dataBridge.getCached<{ chokepoints: Chokepoint[] }>('chokepoints');
    const rows = data?.chokepoints ?? [];
    if (rows.length === 0) {
      this.setFooter('No ship data yet');
      return;
    }
    const gap = (c: Chokepoint) => (c.verified?.below ? 1 - c.verified.below / 100 : c.ships_year_ago ? c.ships_week / c.ships_year_ago : 1);
    const sorted = [...rows].sort((a, b) => gap(a) - gap(b));

    replaceChildren(this.body, ...sorted.map((c) => this.buildRow(c)));
    this.setBadge(rows.filter((c) => c.status !== 'normal').length);
    this.setFooter(`Ships a day, week to ${rows[0].as_of} · IMF PortWatch, and UKMTO for Hormuz`);
  }

  private buildRow(c: Chokepoint): HTMLElement {
    const [label, color] = LABEL[c.status];
    const v = c.verified;
    const share = v?.below ? 100 - v.below : c.ships_year_ago ? Math.min(100, (100 * c.ships_week) / c.ships_year_ago) : 100;
    return h(
      'div',
      {
        style: 'padding:9px 2px;border-bottom:1px solid var(--border);cursor:pointer',
        title: `Show ${c.name} on the map`,
        onClick: () => {
          window.dispatchEvent(new CustomEvent('atlas:fly-to', { detail: { lat: c.lat, lng: c.lon, alt: 1.1 } }));
        },
      },
      h('div', { style: 'display:flex;justify-content:space-between;font-size:0.82rem' },
        h('span', null, c.name),
        h('strong', { style: `color:${color}` }, v ? `At least ${Math.round(v.day)}` : `${Math.round(c.ships_week)}`)),
      h('div', { style: 'height:5px;margin:6px 0;background:rgba(255,255,255,0.09)' },
        h('div', { style: `height:100%;width:${share}%;background:${color}` })),
      h('div', { style: 'display:flex;justify-content:space-between;font-size:0.68rem;color:var(--text-secondary)' },
        h('span', null, v ? 'Verified by the UK’s maritime agency' : label),
        h('span', null, v?.below ? `${v.below}% fewer than before the war` : c.ships_year_ago ? `Last year: ${Math.round(c.ships_year_ago)}` : '')),
    );
  }

  protected onOpen(): void {
    this.render();
  }

  async refresh(): Promise<void> {
    this.render();
  }
}
