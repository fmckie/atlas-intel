// ============================================================================
// Atlas Intel — Score: your guesses against the betting market's
// You guess before seeing the odds. Both are then locked, and scored the same way
// once the question is settled. The rules are in feeds/score.py
// ============================================================================

import { h, replaceChildren } from '@/utils/dom-utils';
import { sanitizeURL } from '@/utils/sanitize';

interface Question { market: string; question: string; url: string; ends: number; about: string }
interface Guess { market: string; question: string; url: string; at: number; ends: number; mine: number; odds: number; guesses: number }
interface Settled { market: string; question: string; url: string; happened: boolean; settled: number; mine: number; odds: number; my_penalty: number; market_penalty: number }
interface Score { questions: Question[]; open: Guess[]; settled: Settled[]; void: number; enough: number; my_average?: number; market_average?: number; closer?: number; level?: number }

const day = (t: number) => new Date(t * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', ...(new Date(t * 1000).getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}) });
const API = '/api/intel/guesses';

export class ScorePanel {
  readonly el = h('section', { class: 'brief score', 'aria-label': 'Score' });
  private data: Score | null = null;
  private note = '';

  constructor(parent: HTMLElement) {
    parent.appendChild(this.el);
    window.addEventListener('keydown', (e) => { if (e.key === 'Escape') this.close(); });
  }

  get isOpen(): boolean { return this.el.classList.contains('open'); }
  open(): void { this.el.classList.add('open', 'fresh'); this.el.scrollTop = 0; this.note = ''; this.render(); void this.load(); }
  close(): void { this.el.classList.remove('open', 'fresh'); }

  private async load(): Promise<void> {
    try {
      const r = await fetch(API);
      if (!r.ok) throw new Error();
      this.data = (await r.json()) as Score;
    } catch { this.note = 'Your guesses couldn’t be loaded. Close this page and open it again.'; }
    if (this.isOpen) this.render();
  }

  private link(text: string, url: string): HTMLElement { return h('a', { href: sanitizeURL(url), target: '_blank', rel: 'noopener noreferrer' }, text); }

  private ask(q: Question): HTMLElement {
    const range = h('input', { type: 'range', min: '1', max: '99', value: '50', 'aria-label': `How likely is it? ${q.question}` }) as HTMLInputElement, shown = h('output', null, '50%');
    const save = h('button', { class: 'lock-in', disabled: 'disabled' }, 'Move the slider first') as HTMLButtonElement, said = h('p', { class: 'said', role: 'status' });
    range.addEventListener('input', () => { shown.textContent = `${range.value}%`; range.style.setProperty('--at', `${((Number(range.value) - 1) / 98) * 100}%`); save.disabled = false; save.textContent = `Lock in ${range.value}%`; });
    save.addEventListener('click', () => void (async () => {
      save.disabled = range.disabled = true;
      save.textContent = 'Saving';
      try {
        const r = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ market: q.market, mine: Number(range.value) }) }), out = (await r.json()) as Guess & { error?: string };
        if (!r.ok) throw new Error(out.error ?? 'That didn’t save. Try again.');
        const gap = Math.round(out.mine - out.odds);
        item.classList.add('locked');
        replaceChildren(said, h('b', null, `You said ${out.mine}%. The market says ${Math.round(out.odds)}%.`), ` ${Math.abs(gap) < 3 ? 'You more or less agree.' : `You think it’s ${gap > 0 ? 'more' : 'less'} likely than they do, by ${Math.abs(gap)} points.`} Both are locked now.`);
        save.remove();
      } catch (e) {
        range.disabled = save.disabled = false;
        save.textContent = `Lock in ${range.value}%`;
        said.textContent = (e as Error).message;
      }
    })());
    const item = h('li', { class: 'ask' }, h('small', null, `${q.about}, ends ${day(q.ends)}`), h('p', { class: 'q' }, q.question), h('div', { class: 'slide' }, h('span', null, 'Won’t happen'), range, h('span', null, 'Will happen'), shown, save), said, h('p', { class: 'rules' }, this.link('Read the exact rules on Polymarket', q.url), ' (this shows the odds, so it’s best after you’ve guessed)'));
    return item;
  }

  private verdict(s: Score): HTMLElement {
    const n = s.settled.length;
    if (!n) return h('p', { class: 'answer' }, s.open.length ? `${s.open.length} ${s.open.length === 1 ? 'guess is' : 'guesses are'} locked in. None has been settled yet.` : 'Who reads the world better, you or the betting markets?');
    const mine = s.my_average!, market = s.market_average!, better = mine < market - 0.05 ? 'You’re' : market < mine - 0.05 ? 'The market is' : 'You’re level, neither';
    return h('div', null, h('p', { class: 'answer' }, `${better} ahead over ${n} settled ${n === 1 ? 'question' : 'questions'}.`),
      h('div', { class: 'scale' }, h('div', null, h('b', null, mine.toFixed(1)), h('span', null, 'your average penalty'), h('small', null, 'Lower is better')), h('div', null, h('b', null, market.toFixed(1)), h('span', null, 'the market’s average penalty'), h('small', null, 'Always saying 50% gets 25')), h('div', null, h('b', null, `${s.closer} of ${n}`), h('span', null, 'questions where you were closer'), h('small', null, s.level ? `${s.level} level` : 'The rest went to the market'))),
      n < s.enough ? h('p', { class: 'aside' }, `That’s too few to mean much. Luck can decide the lead until about ${s.enough} questions have been settled.`) : null);
  }

  private render(): void {
    const s = this.data, top = this.el.scrollTop;
    replaceChildren(this.el,
      h('header', null, h('div', null, h('h2', null, 'Score'), h('p', null, 'You against the betting markets')), h('button', { class: 'close', 'aria-label': 'Close score', onClick: () => this.close() }, '×')),
      this.note ? h('p', { class: 'empty' }, this.note) : '',
      ...(s ? [
        this.verdict(s),
        h('article', null, h('h3', null, 'What do you think?'), h('p', { class: 'aside' }, 'Say how likely each one is. You’ll see the market’s odds only after you lock yours in, so they can’t sway you. Try this page before Conflicts, because that one shows the odds.'),
          s.questions.length ? h('ul', { class: 'asks' }, ...s.questions.map((q) => this.ask(q))) : h('p', { class: 'aside' }, 'You’ve guessed on everything for now. You can update each guess a day after you made it.')),
        s.open.length ? h('article', null, h('h3', null, 'Waiting to be settled'), h('ul', { class: 'guesses' }, ...[...s.open].sort((a, b) => a.ends - b.ends).map((g) => h('li', null, h('span', null, this.link(g.question, g.url), h('small', null, `Ends ${day(g.ends)}. ${g.guesses > 1 ? `${g.guesses} guesses, latest` : 'Guessed'} ${day(g.at)}`)), h('b', null, `${g.mine}%`, h('small', null, 'you')), h('b', null, `${Math.round(g.odds)}%`, h('small', null, 'market then')))))) : '',
        s.settled.length ? h('article', null, h('h3', null, 'Settled'), h('ul', { class: 'guesses' }, ...s.settled.map((g) => h('li', { class: g.my_penalty < g.market_penalty ? 'won' : g.my_penalty > g.market_penalty ? 'lost' : '' }, h('span', null, this.link(g.question, g.url), h('small', null, `${g.happened ? 'It happened' : 'It didn’t happen'}, settled ${day(g.settled)}. You said ${g.mine}%, the market said ${Math.round(g.odds)}%`)), h('b', null, g.my_penalty.toFixed(1), h('small', null, 'you')), h('b', null, g.market_penalty.toFixed(1), h('small', null, 'market')))))) : '',
      ] : [h('p', { class: 'empty' }, this.note ? '' : 'Loading your guesses.')]),
      h('footer', null, `The penalty is the gap between a guess and what happened, squared. 90% on something that happens costs 1. 90% on something that doesn’t costs 81. Being sure only pays if you’re right, so the best plan is to say what you really think. Your guesses are saved on your own computer. Questions and results: Polymarket, whose rulings are sometimes argued over.${s?.void ? ` ${s.void} split evenly by Polymarket, so not scored.` : ''}`));
    this.el.scrollTop = top;
  }
}
