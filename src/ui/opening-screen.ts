import type { Story } from '../story/director.ts';
import { el } from './dom.ts';

/** What the war is about, to read before the first move by whoever plays without scenes. */
export class OpeningScreen {
  readonly element: HTMLElement;

  constructor(story: Story, begin: () => void, leave: () => void) {
    this.element = el('article', { class: 'record' },
      el('header', {}, el('h1', {}, story.war.title)),
      el('section', { class: 'prose' }, ...story.entries.map(({ text }) => el('p', {}, text))),
      el('nav', {},
        el('button', { type: 'button', class: 'primary', onclick: begin }, 'Begin the battle'),
        el('button', { type: 'button', onclick: leave }, 'Choose a commander')));
  }
}
