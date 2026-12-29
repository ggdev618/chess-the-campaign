import type { Game } from '../chess/game.ts';
import type { Story } from '../story/director.ts';
import { makeRecord, paragraphs } from '../story/record.ts';
import { el } from './dom.ts';

interface Actions { back(): void; again(): void; leave(): void }

/** The finished story, to read from top to bottom. */
export class RecordScreen {
  readonly element: HTMLElement;

  constructor(story: Story, game: Game, actions: Actions, away = 'Choose a commander') {
    const record = makeRecord(story, game.moves.map((move) => move.san));
    const button = (text: string, onclick: () => void) => el('button', { type: 'button', onclick }, text);
    const buttons = () => el('nav', {},
      button('Back to the board', actions.back), button('Play again', actions.again), button(away, actions.leave));

    this.element = el('article', { class: 'record' },
      buttons(),
      el('header', {}, el('h1', {}, record.title), el('p', {}, record.subtitle)),
      el('section', { class: 'prose' }, ...record.opening.map((text) => el('p', {}, text))),
      el('ol', { class: 'battle' }, ...record.moments.map(({ move, entries }) => el('li', {},
        el('span', { class: 'move' }, move),
        el('div', {}, ...paragraphs(entries).map(({ personal, text }) => el('p', { class: personal ? 'personal' : '' }, text)))))),
      el('section', { class: 'prose ending' }, ...record.ending.map((text) => el('p', {}, text))),
      buttons());
  }
}
