// ============================================================================
// Atlas Intel — The shell: top bar, stage and floating panels
// ============================================================================

import { Panel } from '@/components/Panel';
import type { Search } from '@/hud/Search';
import { dataBridge } from '@/services/data-bridge';
import { h, replaceChildren } from '@/utils/dom-utils';

export class App {
  readonly stage = h('main', { class: 'stage' });
  private bar = h('header', { class: 'top-bar' });
  private clock = h('time', { class: 'clock' });
  private health = h('span', { class: 'health' });
  private alerts = h('button', { class: 'route-alerts', title: 'Shipping routes well below normal' });
  private panels = new Map<string, Panel>();

  constructor(root: HTMLElement) {
    replaceChildren(root, this.bar, this.stage);
    const tick = () => {
      this.clock.textContent = `${new Date().toISOString().slice(11, 19)} UTC`;
      const all = dataBridge.getStatus(), down = all.filter((s) => s.status === 'unavailable').length, here = all.length - down;
      this.health.textContent = down ? `${here} of ${all.length} feeds` : `${all.length} feeds`;
      this.health.classList.toggle('partial', down > 0);
    };
    tick();
    setInterval(tick, 1000);
    this.alerts.addEventListener('click', () => this.panels.get('chokepoints')?.toggle());
    this.alerts.hidden = true;
  }

  build(pages: { name: string; open: () => void }[], search: Search): void {
    const menu = h('div', { class: 'menu', role: 'menu' }, ...[...this.panels.values()].map((p) => h('button', { role: 'menuitem', onClick: () => { p.toggle(); more.classList.remove('open'); } }, h('b', null, p.config.title), h('span', null, p.config.description))));
    const more = h('div', { class: 'more' }, h('button', { 'aria-haspopup': 'menu', onClick: () => { more.classList.toggle('open'); } }, 'Panels'), menu);
    document.addEventListener('pointerdown', (e) => { if (!more.contains(e.target as Node)) more.classList.remove('open'); });
    window.addEventListener('keydown', (e) => { if (e.key === 'Escape') { more.classList.remove('open'); [...this.panels.values()].filter((p) => p.isOpen).pop()?.close(); } });
    replaceChildren(this.bar, h('h1', null, 'Atlas Intel'), h('nav', { 'aria-label': 'Pages' }, ...pages.map((p) => h('button', { onClick: p.open }, p.name)), more), search.el, h('div', { class: 'state' }, this.alerts, this.health, this.clock));
  }

  setRouteAlerts(count: number): void {
    this.alerts.hidden = count === 0;
    this.alerts.textContent = `${count} shipping route${count === 1 ? '' : 's'} low`;
  }

  register(panel: Panel): void { this.panels.set(panel.id, panel); panel.mount(this.stage); }
  getPanel(id: string): Panel | undefined { return this.panels.get(id); }
  all(): Panel[] { return [...this.panels.values()]; }
}
