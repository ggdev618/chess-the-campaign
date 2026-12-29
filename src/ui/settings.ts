// The parts that choosing a game and joining one have in common.
import { asName, LONGEST } from '../names.ts';
import { el } from './dom.ts';

/** The name is remembered on this computer, and nowhere else. */
export const remembered = (): string => { try { return asName(localStorage.getItem('king') ?? ''); } catch { return ''; } };
export const remember = (name: string): void => { try { localStorage.setItem('king', name); } catch { /* Then it has to be typed again next time. */ } };

export function nameField(value: string, changed: (name: string) => void, hint?: string, needed = false): HTMLElement {
  const input = el('input', { type: 'text', id: 'king', value, maxLength: LONGEST, autocomplete: 'off', spellcheck: false, placeholder: needed ? '' : 'the king', required: needed });
  input.dataset.key = 'king';
  input.oninput = () => { const name = asName(input.value); if (input.value !== name) input.value = name; changed(name); };
  return el('div', { class: 'setting' }, el('label', { class: 'label', htmlFor: 'king' }, 'Your name'), el('div', { class: 'named' }, el('span', {}, 'King'), input),
    ...(hint ? [el('span', { class: 'hint below' }, hint)] : []));
}
/** Two people can only tell a story about each other if both have a name. Says so, and leads there. */
export function nameless(name: string, note: HTMLElement): boolean {
  if (name.trim()) return false;
  note.classList.add('problem');
  note.textContent = 'Type your name first. It is what your friend will fight against.';
  document.getElementById('king')?.focus();
  return true;
}
