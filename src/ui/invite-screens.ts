// What you see before a game with a friend begins: the link to send, the invitation, and what went wrong.
import { TIME_CONTROLS, timeControlName } from '../chess/clock.ts';
import type { Answer } from '../online/messages.ts';
import { sourceLink } from '../site.ts';
import { el } from './dom.ts';
import { nameField, nameless, remember, remembered } from './settings.ts';

const page = (title: string, ...more: HTMLElement[]) => el('section', { class: 'invite' }, el('h1', {}, title), ...more, ...sourceLink());
const button = (text: string, onclick: () => void, primary = false) => el('button', { type: 'button', class: primary ? 'primary' : '', onclick }, text);
const clock = (control: number) => { const it = TIME_CONTROLS[control]!; return it.minutes === Infinity ? 'There is no clock.' : `The clock is ${timeControlName(it)}.`; };

/** Your link, until somebody opens it. */
export function waitingScreen(link: string, cancel: () => void): HTMLElement {
  const field = el('input', { type: 'text', readOnly: true, value: link, id: 'link' });
  field.onfocus = () => field.select();
  const copy = button('Copy link', () => {
    const done = () => { copy.textContent = 'Copied'; };
    // Without permission, the link is selected, ready to be copied by hand.
    if (navigator.clipboard) navigator.clipboard.writeText(link).then(done, () => field.focus());
    else field.focus();
  }, true);
  const waiting = el('p', { class: 'note' }, 'Waiting for your friend. Keep this page open. The game starts as soon as they join.');
  waiting.setAttribute('role', 'status');
  return page('Send this link', el('label', { class: 'who', htmlFor: 'link' }, 'Whoever opens it first plays against you.'),
    el('div', { class: 'link' }, field, copy), waiting, button('Cancel', cancel));
}

/** Somebody has invited you. */
export class JoinScreen {
  readonly element: HTMLElement;
  private readonly note = el('p', { class: 'note' });

  constructor(room: Extract<Answer, { type: 'room' }>, join: (name: string) => void, leave: () => void) {
    this.note.setAttribute('role', 'alert');
    let name = remembered();
    this.element = page(`King ${room.host} wants to play you`,
      el('p', { class: 'who' }, `You play ${room.you === 'white' ? 'White, and move first' : 'Black'}. ${clock(room.control)}`),
      el('div', { class: 'settings' }, nameField(name, (typed) => { name = typed; }, 'In the story they fight against this king.', true)),
      el('div', { class: 'link' }, button('Join the game', () => { if (nameless(name, this.note)) return; name = name.trim(); remember(name); join(name); }, true), button('Not now', leave)), this.note);
  }
  problem(text: string): void {
    this.note.classList.add('problem');
    this.note.textContent = text;
  }
}

export const noticeScreen = (title: string, text: string, leave: () => void): HTMLElement =>
  page(title, el('p', { class: 'who' }, text), button('Go to the first page', leave, true));
export const connectingScreen = (direct: boolean): HTMLElement => {
  const text = el('p', { class: 'who' }, direct ? 'If this takes long, your friend may have closed the game. Whoever made the link has to keep it open.' : 'If this takes long, the computer that hosts the game may be asleep or switched off.');
  text.setAttribute('role', 'status');
  return page('Connecting…', text);
};
