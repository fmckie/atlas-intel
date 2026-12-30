// ============================================================================
// Atlas Intel — Live updates
// Listens to what each feed is doing and fetches its data the moment it lands,
// so nothing has to be polled. If the stream drops, polling takes over again.
// ============================================================================

import { dataBridge } from '@/services/data-bridge';

export interface Job { id: string; name: string; file: string; every: number; state: 'waiting' | 'loading' | 'fresh' | 'failed'; at: number | null; done: number; total: number; note: string | null }
export type Link = 'connecting' | 'live' | 'no-updates' | 'lost';

const STALE = 45; // seconds without a sign of life from the updater

class LiveUpdates {
  jobs: Job[] = [];
  link: Link = 'connecting';
  private beat = 0;
  private listeners = new Set<() => void>();
  private last = new Map<string, string>();

  start(): void {
    const source = new EventSource('/api/stream');
    source.onmessage = (e) => this.read(JSON.parse(e.data) as { beat?: number; jobs?: Job[] });
    source.onerror = () => { if (this.link !== 'connecting' || source.readyState === EventSource.CLOSED) this.set('lost'); };
    setInterval(() => { if (this.link === 'live' && Date.now() / 1000 - this.beat > STALE) this.set('no-updates'); }, 5000);
  }

  on(callback: () => void): void { this.listeners.add(callback); }

  private read(d: { beat?: number; jobs?: Job[] }): void {
    const first = !this.last.size;
    this.beat = d.beat ?? 0;
    this.jobs = d.jobs ?? [];
    for (const job of this.jobs) {
      const mark = `${job.at}/${job.state === 'loading' ? job.done : 0}`, before = this.last.get(job.id);
      this.last.set(job.id, mark);
      const arrived = job.state === 'loading' ? job.done > 0 : job.state === 'fresh';
      if (!first && before !== mark && arrived) dataBridge.refreshFile(job.file);
    }
    this.set(Date.now() / 1000 - this.beat > STALE ? 'no-updates' : 'live');
  }

  private set(link: Link): void {
    this.link = link;
    dataBridge.pushed = link === 'live';
    this.listeners.forEach((run) => run());
  }
}

export const live = new LiveUpdates();
