import type { Color, Square } from 'chessops/types';
import { opposite } from 'chessops/util';
import { formatClock, NO_CLOCK } from '../chess/clock.ts';
import type { GameEnd, PlayedMove } from '../chess/game.ts';
import type { Playing } from '../match.ts';
import type { Story, StoryEntry } from '../story/director.ts';
import { VALUE } from '../story/facts.ts';
import { groundOf } from '../story/map.ts';
import type { Scene } from '../story/scene.ts';
import { Board, image } from './board.ts';
import { el } from './dom.ts';
import type { Music } from './music.ts';
import { hasVoice, type Narrator } from './narrator.ts';
import { isElsewhere, Theatre, type Scenes } from './theatre.ts';

export function describeEnd(end: GameEnd, you: Color, enemy: string): string {
  if (!end.winner) {
    return {
      stalemate: 'Draw by stalemate.',
      repetition: 'Draw. The same position came up three times.',
      'fifty moves': 'Draw. Fifty moves without a capture or pawn move.',
      'not enough pieces': 'Draw. Neither side has enough pieces to mate.',
      'time, but no mate possible': 'Draw. Time ran out, but the other side could not mate.',
    }[end.reason as string] ?? 'Draw.';
  }
  const won = end.winner === you;
  switch (end.reason) {
    case 'checkmate': return won ? `Checkmate. The king beat ${enemy}.` : `Checkmate. ${enemy} wins.`;
    case 'time': return won ? `${enemy} ran out of time. The king wins.` : `The king ran out of time. ${enemy} wins.`;
    case 'left': return won ? `${enemy} didn't come back. The king wins.` : `The king was away too long. ${enemy} wins.`;
    default: return won ? `${enemy} resigned. The king wins.` : `The king resigned. ${enemy} wins.`;
  }
}

interface Actions { again(): void; leave(): void; read(): void }

/** How long a move is seen on the board before its scene, in milliseconds: when the board is large, and when it is small already. */
const SEEN = { large: 850, small: 450 };
/** After your scene the picture stays large for this long, in case the reply comes at once. */
const REPLY = 1300;
const pause = (ms: number) => new Promise<void>((done) => { setTimeout(done, ms); });

export class GameScreen {
  readonly element: HTMLElement;
  private match: Playing;
  private enemy: string;
  private timed: boolean;
  private actions: Actions;
  private board: Board;
  private clocks: Record<Color, HTMLElement>;
  private strips: Record<Color, HTMLElement>;
  /** What each side has taken, beside its name. */
  private taken: Record<Color, HTMLElement> = { white: el('span', { class: 'taken' }), black: el('span', { class: 'taken' }) };
  private status = el('span', { class: 'status' });
  private list = el('ol', { class: 'moves', tabIndex: 0 });
  private footer = el('div', { class: 'footer' });
  private story?: Story;
  private tale = el('div', { class: 'tale', tabIndex: 0 });
  /** Tells about whoever the player points at, beside them. */
  private about = el('div', { class: 'about', id: 'about', hidden: true });
  private news = el('p', { class: 'visually-hidden' });
  private theatre: Theatre | undefined;
  private narrator: Narrator | undefined;
  private music: Music | undefined;
  /** The board and the two names, which have to be left alone while a scene plays. */
  private table: HTMLElement | undefined;
  private notes: HTMLElement | undefined;
  private back: ReturnType<typeof setTimeout> | undefined;
  /** Whether the keyboard was on the board when it was taken away. */
  private typing = false;
  private told = new Set<StoryEntry>();
  private closed = false;
  private frame = 0;
  private shown = '';

  constructor(match: Playing, enemy: string, about: string, story: Story | undefined, scenes: Scenes | undefined, music: Music | undefined, actions: Actions) {
    this.match = match;
    this.enemy = enemy;
    this.actions = actions;
    this.story = story;
    this.narrator = scenes?.narrator;
    this.music = music;
    const { you } = match;
    const them = opposite(you);
    this.board = new Board(you, (uci) => match.play(uci), story && ((square) => groundOf(square, you)));
    this.timed = match.clock.control !== NO_CLOCK;
    const clock = () => el('span', { class: this.timed ? 'clock' : 'to-move' }, this.timed ? '' : 'To move');
    this.clocks = { white: clock(), black: clock() };
    const strip = (color: Color, name: string, extra: HTMLElement) => el('div', { class: 'strip' },
      el('div', {}, el('strong', {}, name), extra, this.taken[color]), this.clocks[color]);
    const theirs = strip(them, enemy, this.status);
    const yours = strip(you, story && story.title !== 'the king' ? story.title : 'The king', el('span', { class: 'status' }, you === 'white' ? 'White' : 'Black'));
    this.strips = you === 'white' ? { white: yours, black: theirs } : { white: theirs, black: yours };
    this.status.dataset.about = about;
    this.list.setAttribute('aria-label', 'Moves');
    this.news.setAttribute('aria-live', 'assertive');
    if (story && scenes) {
      const theatre = new Theatre(scenes, story.war.title);
      this.theatre = theatre;
      theatre.onScene = (scene, entry) => { this.name(scene); this.addEntries([entry]); };
      this.table = el('div', { class: 'table' }, theirs, this.board.element, yours);
      this.notes = el('aside', { class: 'notes' }, this.list, this.footer);
      // The words are under the pictures. Kept for whoever has the screen read to them.
      this.tale.classList.add('visually-hidden');
      theatre.element.append(this.controls(theatre));
      this.element = el('div', { class: 'game with-scenes cinema intro' }, this.table, theatre.element, this.notes, this.tale, this.news);
      document.addEventListener('keydown', this.press, true);
    } else {
      this.element = el('div', { class: 'game' }, this.board.element,
        el('aside', { class: `panel${story ? ' with-story' : ''}` },
          theirs, ...(story ? [this.tale] : []), this.list, this.footer, yours),
        this.news);
    }
    if (story) this.beginStory(story);

    // What was played before this page was opened.
    for (const move of match.game.moves) this.addMove(move);
    match.onChange = (move) => this.update(move);
    match.onCompany = () => { this.drawStatus(); this.drawFooter(); };
    this.update();
    const tick = () => {
      this.drawClocks();
      this.frame = requestAnimationFrame(tick);
    };
    tick();
  }

  /** Tells the opening, unless you have heard it, and then lets the battle begin. */
  async begin(opening: StoryEntry[]): Promise<void> {
    const { theatre } = this;
    if (theatre) {
      this.cinema(true);
      theatre.prepare(opening.slice(0, 3));
      const shown = await theatre.ready;
      if (this.closed) return;
      // Once more, for a voice that has only just arrived.
      theatre.prepare(opening.slice(0, 3));
      if (opening.length && this.match.meet) {
        await theatre.voiced(opening);
        await this.together(0, 'begin');
      }
      if (this.closed) return;
      this.music?.play();
      if (shown) await theatre.play(opening);
      else this.withoutScenes(opening);
      if (opening.length) await this.together(0, 'end');
      if (this.closed) return;
      this.element.classList.remove('intro');
      this.board.mark();
      // If they move first, their scene may follow at once. Two people always see the board at the same time.
      if (shown && this.match.you === 'black' && !this.match.meet) this.back = setTimeout(() => this.cinema(false), REPLY);
      else this.cinema(false);
    } else this.music?.play();
    this.match.start();
  }
  /** Waits for the other person, if there is one, and says so if it takes a moment. */
  private async together(move: number, when: 'begin' | 'end'): Promise<void> {
    const met = this.match.meet?.(move, when);
    if (!met) return;
    const slow = setTimeout(() => this.theatre?.wait(`Waiting for ${this.enemy}…`), 700);
    await met;
    clearTimeout(slow);
    this.theatre?.wait('');
  }
  /** The words take the place of the pictures. */
  private withoutScenes(opening: StoryEntry[]): void {
    this.tale.classList.remove('visually-hidden');
    this.theatre!.element.append(this.tale);
    this.theatre = undefined;
    this.addEntries(opening);
  }

  close(): void {
    this.closed = true;
    // The clocks don't wait for a scene nobody can see.
    this.theatre?.close();
    this.music?.stop();
    clearTimeout(this.back);
    document.removeEventListener('keydown', this.press, true);
    cancelAnimationFrame(this.frame);
    this.match.close();
  }

  /** Either the picture is large and the board is out of reach, or the board is large and it's your move. */
  private cinema(on: boolean): void {
    clearTimeout(this.back);
    const { table, notes } = this;
    if (!table || !notes || this.inCinema === on && table.inert === on) return;
    if (on) this.typing = table.contains(document.activeElement);
    this.element.classList.toggle('cinema', on);
    table.inert = notes.inert = on;
    if (on) return this.tell();
    this.theatre?.settle();
    if (this.typing) this.board.refocus();
  }
  private get inCinema(): boolean { return this.element.classList.contains('cinema'); }
  private readonly press = (event: KeyboardEvent): void => {
    if (!this.inCinema || !this.element.isConnected || (event.target as Element).closest?.('.controls') || ![' ', 'Enter', 'Escape'].includes(event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    if (!event.repeat) this.theatre?.skip();
  };
  private toggle(name: string, one: { muted: boolean }): HTMLElement {
    const it = el('button', { type: 'button', class: 'toggle', onclick: (event) => { event.stopPropagation(); one.muted = !one.muted; draw(); } });
    const draw = () => { it.textContent = `${name} ${one.muted ? 'off' : 'on'}`; it.setAttribute('aria-pressed', String(!one.muted)); };
    draw();
    return it;
  }
  private controls(theatre: Theatre): HTMLElement {
    const button = (text: string, onclick: () => void, more = '') => el('button', { type: 'button', class: more, onclick: (event) => { event.stopPropagation(); onclick(); } }, text);
    const { narrator, music } = this;
    const voice = narrator && this.toggle('Voice', narrator);
    if (voice) void hasVoice().then((there) => { if (!there) voice.remove(); });
    return el('div', { class: 'controls' }, ...(voice ? [voice] : []), ...(music ? [this.toggle('Music', music)] : []),
      button('Skip scene', () => theatre.skip(), 'skip'), button('Skip intro', () => theatre.skipAll(), 'skip-intro'));
  }

  /** Shows the scenes that belong to a move, and brings the board back when it's needed again. */
  private async present(entries: StoryEntry[], moved: boolean): Promise<void> {
    const { theatre, match } = this;
    if (!theatre) return;
    clearTimeout(this.back);
    theatre.prepare(entries);
    // The voice is made meanwhile. Whatever it still needs is waited for here, and not in front of a silent picture.
    await Promise.all([moved && pause(this.inCinema ? SEEN.small : SEEN.large), theatre.voiced(entries)]);
    if (this.closed) return;
    // The end of the game, if there was no last move, comes after everything that was played.
    const step = match.game.moves.length + (moved ? 0 : 1);
    await this.together(step, 'begin');
    if (this.closed) return;
    this.cinema(true);
    await theatre.play(entries);
    if (this.closed) return;
    await this.together(step, 'end');
    if (this.closed) return;
    if (match.meet || match.game.end || match.game.turn === match.you) this.cinema(false);
    else this.back = setTimeout(() => this.cinema(false), REPLY);
  }

  /** Marks on the board where a scene is, and who is in it. */
  private name(scene: Scene): void {
    if (isElsewhere(scene)) return this.board.mark();
    const people = new Set([scene.actor, ...scene.friends, ...scene.foes].map(({ id }) => id));
    this.board.mark(scene.ground, scene.beyond, scene.past ? undefined : new Set([...this.match.game.pieces()].flatMap(([square, id]) => (people.has(id) ? [square] : []))));
  }

  private drawClocks(): void {
    const { clock, game } = this.match;
    if (!this.timed) {
      for (const color of ['white', 'black'] as const) this.strips[color].classList.toggle('active', !game.end && game.turn === color);
      return;
    }
    const text = `${formatClock(clock.remaining('white'))} ${formatClock(clock.remaining('black'))} ${clock.active}`;
    if (text === this.shown) return;
    this.shown = text;
    for (const color of ['white', 'black'] as const) {
      const left = clock.remaining(color);
      this.clocks[color].textContent = formatClock(left);
      this.clocks[color].classList.toggle('low', left < 20_000);
      this.strips[color].classList.toggle('active', clock.active === color);
    }
  }

  private beginStory(story: Story): void {
    this.tale.setAttribute('aria-label', 'Story');
    this.tale.setAttribute('role', 'log');
    this.board.onInspect = (square) => this.tell(square);
    this.board.element.append(this.about);
    this.tale.append(el('h2', {}, story.war.title));
    if (!this.theatre) this.addEntries(story.entries);
  }

  /** Says who stands here, and what there is to know about them. */
  private tell(square?: Square): void {
    const id = square === undefined ? undefined : this.match.game.pieceAt(square);
    this.about.hidden = !id;
    if (square === undefined || !id) return;
    const { name, lines } = this.story!.battle.describe(id);
    this.about.replaceChildren(el('strong', {}, name), ...lines.map(({ about, text }) => el('p', {}, ...(about ? [el('span', {}, about), ' '] : []), text)));
    // Toward the middle of the board, so that it is never cut off and never covers the piece.
    const { column, row } = this.board.spot(square);
    const { style } = this.about;
    Object.assign(style, { left: '', right: '', top: '', bottom: '' });
    if (column < 4) style.left = `${(column + 1) * 12.5 + 1}%`; else style.right = `${(8 - column) * 12.5 + 1}%`;
    if (row < 4) style.top = `${row * 12.5}%`; else style.bottom = `${(7 - row) * 12.5}%`;
  }
  /** What each side has taken, the strongest last, and how far ahead you are in points. */
  private drawTaken(): void {
    const { game, you } = this.match;
    const gone = game.moves.flatMap(({ captured, color }) => (captured ? [{ by: color, role: captured.role }] : []))
      .sort((a, b) => VALUE[a.role] - VALUE[b.role] || a.role.localeCompare(b.role));
    const lead = [...game.position().board].reduce((sum, [, { color, role }]) => sum + (color === you ? 1 : -1) * VALUE[role], 0);
    for (const color of ['white', 'black'] as const) {
      const mine = gone.filter(({ by }) => by === color);
      this.taken[color].replaceChildren(
        ...mine.map(({ role }, i) => el('img', { src: image(opposite(color), role), alt: '', class: mine[i - 1]?.role === role ? 'same' : '' })),
        ...(color === you && lead ? [el('span', { class: 'lead' }, `${lead > 0 ? '+' : '−'}${Math.abs(lead)}`)] : []));
      const said = mine.length ? `Taken: ${mine.map(({ role }) => role).join(', ')}.` : '';
      this.taken[color].setAttribute('role', 'img');
      this.taken[color].setAttribute('aria-label', `${said}${color === you && lead ? ` The king is ${Math.abs(lead)} ${lead > 0 ? 'ahead' : 'behind'}.` : ''}`.trim() || 'Nothing taken');
    }
  }

  private addEntries(entries: StoryEntry[]): void {
    entries = entries.filter((entry) => !this.told.has(entry) && !entry.untold);
    if (entries.length === 0) return;
    for (const entry of entries) this.told.add(entry);
    this.tale.querySelectorAll('.new').forEach((node) => node.classList.remove('new'));
    for (const { kind, text } of entries) this.tale.append(el('p', { class: `${kind} new` }, text));
    if (this.match.game.moves.length > 0) this.tale.scrollTop = this.tale.scrollHeight;
  }

  private update(move?: PlayedMove): Promise<void> | undefined {
    const { match, story } = this;
    const { game } = match;
    // The story hears about a move only once it has been played.
    const beat = story && move ? story.tell(game, move) : story && game.end && !story.outcome ? story.finish(game) : undefined;
    const entries = beat?.entries.filter(({ untold }) => !untold) ?? [];
    let showing: Promise<void> | undefined;
    if (this.theatre && entries.length) showing = this.present(entries, !!move);
    else {
      this.addEntries(entries);
      if (move) this.cinema(false);
    }
    // From the move until its last scene is over. Until then nobody can move, and the board doesn't look as if they could.
    this.element.classList.toggle('showing', !!showing);
    void showing?.finally(() => this.element.classList.remove('showing'));
    if (beat) this.music?.follow(beat.entries, !!game.end);
    const last = game.moves.at(-1);
    this.board.update({
      position: game.position(),
      people: game.pieces(),
      ribbons: story?.ribbons() ?? new Map(),
      names: story && ((id) => story.battle.label(id)),
      legal: match.yourTurn && !showing ? game.legalMoves() : [],
      ...(last && { last }),
    });
    if (move) this.addMove(move);
    this.drawTaken();
    this.tell();
    this.drawStatus();
    this.drawFooter();
    // After the footer, because it changes how much room these have.
    this.list.scrollTop = this.list.scrollHeight;
    if (game.end) this.news.textContent = describeEnd(game.end, match.you, this.enemy);
    else if (move) this.news.textContent = `${move.color === match.you ? 'The king' : this.enemy}: ${move.san}`;
    return showing;
  }

  private drawStatus(): void {
    const { game, problem, you, company } = this.match;
    const waiting = !game.end && !problem && game.turn !== you;
    this.status.textContent = company && !company.connected ? 'The connection is lost. Trying again…'
      : company?.left ? 'Has left'
      : company && !company.here ? 'Lost the connection. They may come back'
      : waiting && company?.watching ? 'Watching the scene…'
      : waiting ? 'Thinking…' : this.status.dataset.about!;
  }

  private addMove(move: PlayedMove): void {
    if (move.color === 'white') {
      this.list.append(el('li', {}, el('span', { class: 'number' }, `${(move.ply + 1) / 2}`)));
    }
    this.list.querySelector('.current')?.classList.remove('current');
    this.list.lastElementChild!.append(el('span', { class: 'san current' }, move.san));
  }

  private drawFooter(): void {
    const { match } = this;
    const button = (text: string, onclick: () => void, primary = false) =>
      el('button', { type: 'button', class: primary ? 'primary' : '', onclick }, text);
    const { company } = match;
    if (match.game.end && company) {
      const { you, them } = company.again;
      const again = button(you ? `Waiting for ${this.enemy}…` : 'Play again', this.actions.again, true);
      again.disabled = you || !company.connected;
      this.footer.replaceChildren(
        el('p', { class: 'result' }, describeEnd(match.game.end, match.you, this.enemy)),
        ...(this.story ? [button('Read the story', this.actions.read)] : []),
        ...(company.left ? [el('p', {}, `${this.enemy} has left.`)] : [...(them && !you ? [el('p', {}, `${this.enemy} wants to play again.`)] : []), again]),
        button('Leave', this.actions.leave));
    } else if (company && !company.connected) {
      if (!this.footer.querySelector('.lost')) this.footer.replaceChildren(
        el('p', { class: 'lost' }, 'The game goes on by itself as soon as the connection is back.'), button('Leave', this.actions.leave));
    } else if (company?.canClaim) {
      if (!this.footer.querySelector('.claim')) this.footer.replaceChildren(
        el('p', { class: 'claim' }, `${this.enemy} has been away for two minutes. You can take the win, or wait for them.`),
        button('Take the win', () => company.claim(), true));
    } else if (match.game.end) {
      this.footer.replaceChildren(
        el('p', { class: 'result' }, describeEnd(match.game.end, match.you, this.enemy)),
        ...(this.story ? [button('Read the story', this.actions.read, true)] : []),
        button('Play again', this.actions.again, !this.story),
        button('Choose a commander', this.actions.leave));
    } else if (match.problem) {
      this.footer.replaceChildren(
        el('p', { class: 'problem' }, `${this.enemy} couldn't move: ${match.problem}.${this.timed ? ' The clocks are stopped.' : ''}`),
        button('Try again', () => match.retry(), true),
        button('Leave game', this.actions.leave));
    } else if (!this.footer.querySelector('.resign, .confirm') || this.footer.querySelector('.claim')) {
      this.offerResign();
    }
  }

  private offerResign(): void {
    const resign = el('button', { type: 'button', class: 'resign' }, 'Resign');
    resign.onclick = () => {
      const yes = el('button', { type: 'button', class: 'confirm' }, 'Yes, resign');
      yes.onclick = () => this.match.resign();
      const no = el('button', { type: 'button', onclick: () => this.offerResign() }, 'Keep playing');
      this.footer.replaceChildren(yes, no);
      no.focus();
    };
    this.footer.replaceChildren(resign, ...(this.music && !this.table ? [this.toggle('Music', this.music)] : []));
  }
}
