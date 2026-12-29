import type { Color } from 'chessops/types';
import { DEFAULT_TIME_CONTROL, TIME_CONTROLS, timeControlName, type TimeControl } from '../chess/clock.ts';
import { COMMANDERS, highestLevel, LEVEL_STEP, lowestLevel, type Commander } from '../players/bots/commanders.ts';
import { sourceLink } from '../site.ts';
import { el } from './dom.ts';
import { hasVoice } from './narrator.ts';
import { nameField, nameless, remember, remembered } from './settings.ts';

export type Side = Color | 'random';

export interface Setup {
  commander: Commander;
  level: number;
  control: TimeControl;
  side: Side;
  /** The story with a scene for each move, the story as words only, or neither. */
  story: 'scenes' | 'text' | 'off';
  /** What you are called, without "King". Empty if you didn't say. */
  king: string;
}

const SIDES: { value: Side; label: string }[] = [
  { value: 'white', label: 'White' },
  { value: 'black', label: 'Black' },
  { value: 'random', label: 'Random' },
];

const STORY: { value: Setup['story']; label: string }[] = [{ value: 'scenes', label: 'With scenes' }, { value: 'text', label: 'Text only' }, { value: 'off', label: 'Off' }];


export type EngineState = 'loading' | 'ready' | { failed: string };

export class SelectScreen {
  readonly element: HTMLElement;
  private setup: Setup;
  private detail = el('section', { class: 'detail' });
  private engines: EngineState = 'loading';
  private onStart: (setup: Setup) => void;
  private onRetry: () => void;
  /** Whether you play a friend, and not a commander. */
  private friend = false;
  private onInvite: (setup: Setup) => void;

  constructor(last: Setup | undefined, onStart: (setup: Setup) => void, onRetry: () => void, onInvite: (setup: Setup) => void) {
    this.onStart = onStart;
    this.onRetry = onRetry;
    this.onInvite = onInvite;
    const first = COMMANDERS[0]!;
    this.setup = last ?? {
      commander: first, level: first.homeLevel, control: DEFAULT_TIME_CONTROL, side: 'white', story: 'scenes', king: remembered(),
    };
    const roster = el('fieldset', { class: 'roster' }, el('legend', {}, 'Choose who to play'));
    for (const commander of COMMANDERS) {
      const input = el('input', {
        type: 'radio', name: 'commander', value: commander.id, checked: commander === this.setup.commander,
      });
      input.onchange = () => {
        this.friend = false;
        this.setup = { ...this.setup, commander, level: commander.homeLevel };
        this.render();
      };
      roster.append(el('label', {}, input,
        el('span', { class: 'name' }, commander.name),
        el('span', { class: 'level' }, String(commander.homeLevel))));
    }
    const friend = el('input', { type: 'radio', name: 'commander', value: 'friend' });
    friend.onchange = () => { this.friend = true; this.render(); };
    roster.append(el('label', { class: 'friend' }, friend, el('span', { class: 'name' }, 'A friend'), el('span', { class: 'level' }, 'Online')), ...sourceLink());
    this.detail.setAttribute('aria-live', 'polite');
    this.element = el('div', { class: 'select' }, roster, this.detail);
    this.render();
    // It takes a while to get ready, so it begins while you are still choosing.
    void hasVoice();
  }

  setEngines(state: EngineState): void {
    this.engines = state;
    // A friend needs no engines, and somebody may be typing.
    if (!this.friend) this.render();
  }

  private render(): void {
    const { commander, level } = this.setup;
    // Rebuilding the panel would drop keyboard focus, so remember it.
    const focused = this.detail.contains(document.activeElement)
      ? (document.activeElement as HTMLElement).dataset.key : undefined;
    const focus = () => { if (focused) this.detail.querySelector<HTMLElement>(`[data-key="${focused}"]`)?.focus(); };
    if (this.friend) {
      this.renderFriend();
      return focus();
    }

    const step = (by: number, label: string) => {
      const button = el('button', { type: 'button' }, by < 0 ? '−' : '+');
      button.dataset.key = label;
      button.setAttribute('aria-label', label);
      const next = level + by;
      // Kept focusable at the ends of the range, so the keyboard isn't lost.
      const possible = next >= lowestLevel(commander) && next <= highestLevel(commander);
      button.setAttribute('aria-disabled', String(!possible));
      button.onclick = () => {
        if (!possible) return;
        this.setup = { ...this.setup, level: next };
        this.render();
      };
      return button;
    };

    const start = el('button', { type: 'button', class: 'primary' });
    start.dataset.key = 'start';
    const note = el('p', { class: 'note' });
    if (this.engines === 'ready') {
      start.textContent = `Play ${commander.name}`;
      start.onclick = () => {
        const king = this.setup.king.trim();
        if (this.taken()) { note.textContent = `The king you are fighting is called ${commander.name} already. Choose another name for yourself.`; note.classList.add('problem'); return; }
        remember(king);
        this.onStart({ ...this.setup, king });
      };
    } else if (this.engines === 'loading') {
      start.textContent = 'Getting ready…';
      start.disabled = true;
    } else {
      start.textContent = 'Try again';
      start.onclick = () => this.onRetry();
      note.textContent = `The commanders couldn't be loaded: ${this.engines.failed}. If you haven't yet, run "npm run models".`;
      note.classList.add('problem');
    }

    this.detail.replaceChildren(
      el('h1', {}, commander.name),
      el('p', { class: 'who' }, `${commander.who}.`),
      el('p', { class: 'plays' }, `${commander.plays}.`),
      el('div', { class: 'settings' },
        el('div', { class: 'setting' },
          el('span', { class: 'label' }, 'Level'),
          el('div', { class: 'stepper' }, step(-LEVEL_STEP, 'Lower level'), el('output', {}, String(level)), step(LEVEL_STEP, 'Higher level')),
          el('span', { class: 'hint' }, `${lowestLevel(commander)} to ${highestLevel(commander)}, on the Lichess blitz scale`)),
        this.clock(),
        this.options('The king plays', 'side', SIDES),
        this.options('Story', 'story', STORY, () => this.render()),
        ...(this.setup.story !== 'off' ? [nameField(this.setup.king, (king) => { this.setup = { ...this.setup, king }; })] : []),),
      start, note);
    focus();
  }

  private renderFriend(): void {
    const note = el('p', { class: 'note' });
    note.setAttribute('role', 'alert');
    this.detail.replaceChildren(
      el('h1', {}, 'A friend'),
      el('p', { class: 'who' }, 'You get a link to send. The game starts when your friend opens it.'),
      el('p', { class: 'plays' }, 'Each of you is told the war from your own side, and the enemy king has the name that the other one typed in.'),
      el('div', { class: 'settings' }, this.clock(), this.options('The king plays', 'side', SIDES), nameField(this.setup.king, (king) => { this.setup = { ...this.setup, king }; }, 'In the story your friend fights against this king.', true)),
      el('button', { type: 'button', class: 'primary', onclick: () => { const king = this.setup.king.trim(); if (nameless(king, note)) return; remember(king); this.onInvite({ ...this.setup, king }); } }, 'Get a link'), note);
  }

  private taken(): boolean { return this.setup.story !== 'off' && this.setup.king.trim().toLowerCase() === this.setup.commander.name.toLowerCase(); }

  private clock(): HTMLElement { return this.options('Clock', 'control', TIME_CONTROLS.map((control) => ({ value: control, label: timeControlName(control) }))); }

  private options<K extends 'control' | 'side' | 'story'>(label: string, key: K, choices: { value: Setup[K]; label: string }[], chosen?: () => void, hint?: string) {
    const group = el('div', { class: 'choices' });
    group.setAttribute('role', 'radiogroup');
    group.setAttribute('aria-label', label);
    for (const choice of choices) {
      const input = el('input', { type: 'radio', name: key, checked: this.setup[key] === choice.value });
      input.dataset.key = `${key} ${choice.label}`;
      input.onchange = () => { this.setup = { ...this.setup, [key]: choice.value }; chosen?.(); };
      group.append(el('label', {}, input, el('span', {}, choice.label)));
    }
    return el('div', { class: 'setting' }, el('span', { class: 'label' }, label), group, ...(hint ? [el('span', { class: 'hint below' }, hint)] : []));
  }
}
