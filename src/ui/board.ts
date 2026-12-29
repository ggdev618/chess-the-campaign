// A 2D board. Pieces are keyed by PieceId, so the same person slides from
// square to square. Works with click, drag and keyboard.
import type { Chess } from 'chessops/chess';
import type { Color, Role, Square } from 'chessops/types';
import { makeSquare, roleToChar } from 'chessops/util';
import type { PieceId } from '../chess/game.ts';
import { PROMOTION_ROLES, type LegalMove } from '../chess/moves.ts';
import type { Ground } from '../story/map.ts';
import { el } from './dom.ts';
import { ValleyMap } from './valley-map.ts';

export interface BoardView {
  position: Chess;
  people: ReadonlyMap<Square, PieceId>;
  /** Moves the person may play now. Empty when it isn't their turn. */
  legal: LegalMove[];
  last?: { from: Square; to: Square };
  /** People who belong together: the same colour for both. */
  ribbons: ReadonlyMap<PieceId, number>;
  /** What to write above each piece. */
  names?: ((id: PieceId) => string) | undefined;
}

export const image = (color: Color, role: Role) =>
  `${import.meta.env.BASE_URL}pieces/${color[0]}${roleToChar(role).toUpperCase()}.svg`;

export class Board {
  readonly element: HTMLElement;
  private bottom: Color;
  private onMove: (uci: string) => void;
  private squares: HTMLButtonElement[] = [];
  private pieces = new Map<PieceId, { node: HTMLElement; image: HTMLImageElement; name: HTMLElement }>();
  private map: ValleyMap | undefined;
  /** Called with a square when the pointer or keyboard reaches it. */
  onInspect: (square: Square | undefined) => void = () => {};
  private layer = el('div', { class: 'pieces' });
  private view?: BoardView;
  private selected?: Square;
  private focus: Square;
  private drag?: { from: Square; node: HTMLElement; startX: number; startY: number; moved: boolean; wasSelected: boolean };
  private picker?: HTMLElement;

  /** `place` says which place a square is, if there is a story. Then the valley is drawn on the board. */
  constructor(bottom: Color, onMove: (uci: string) => void, place?: (square: Square) => Ground) {
    this.bottom = bottom;
    this.onMove = onMove;
    this.focus = bottom === 'white' ? 12 : 52;
    const grid = el('div', { class: 'squares' });
    grid.setAttribute('role', 'group');
    grid.setAttribute('aria-label', 'Chess board. Use the arrow keys to move between squares and Enter to choose.');
    for (let i = 0; i < 64; i++) {
      const square = bottom === 'white' ? i ^ 56 : i ^ 7;
      const dark = ((square >> 3) + (square & 7)) % 2 === 0;
      const button = el('button', { type: 'button', class: `square ${dark ? 'dark' : 'light'}` });
      button.dataset.square = makeSquare(square);
      if (place) button.dataset.place = place(square);
      if (i >= 56) button.append(el('span', { class: 'file' }, makeSquare(square)[0]!));
      if (i % 8 === 0) button.append(el('span', { class: 'rank' }, makeSquare(square)[1]!));
      this.squares[square] = button;
      grid.append(button);
    }
    this.map = place && new ValleyMap();
    this.element = el('div', { class: 'board' }, grid, ...(this.map ? [this.map.element] : []), this.layer);
    this.element.addEventListener('pointerdown', (event) => this.press(event));
    this.element.addEventListener('pointermove', (event) => this.move(event));
    this.element.addEventListener('pointerup', (event) => this.release(event));
    this.element.addEventListener('pointercancel', () => this.dropBack());
    this.element.addEventListener('pointerleave', () => this.onInspect(undefined));
    this.element.addEventListener('focusin', () => this.onInspect(this.focus));
    this.element.addEventListener('keydown', (event) => this.key(event));
  }

  update(view: BoardView): void {
    this.view = view;
    this.dropBack();
    this.closePicker();
    this.selected = undefined;
    const present = new Set(view.people.values());
    for (const [id, { node }] of this.pieces) {
      if (present.has(id)) continue;
      node.remove();
      this.pieces.delete(id);
    }
    for (const [square, id] of view.people) {
      const piece = view.position.board.get(square)!;
      let shown = this.pieces.get(id);
      if (!shown) {
        const picture = el('img', { alt: '', draggable: false });
        const name = el('span', { class: 'who', ariaHidden: 'true' });
        shown = { node: el('div', { class: 'piece' }, picture, name), image: picture, name };
        this.pieces.set(id, shown);
        this.layer.append(shown.node);
      }
      const src = image(piece.color, piece.role);
      if (shown.image.getAttribute('src') !== src) shown.image.src = src;
      shown.name.textContent = view.names?.(id) ?? '';
      const ribbon = view.ribbons.get(id);
      if (ribbon === undefined) delete shown.node.dataset.ribbon;
      else shown.node.dataset.ribbon = String(ribbon);
      this.place(shown.node, square);
    }
    this.paint();
  }
  /** Shows which part of the board a scene is happening in, which part it reaches into, and who is in it. */
  mark(here?: Ground, beyond?: Ground, who: ReadonlySet<Square> = new Set()): void {
    this.map?.light(here, beyond);
    this.squares.forEach((button, square) => button.classList.toggle('in-scene', who.has(square)));
  }
  /** Goes back to the square that was chosen last, for whoever plays with the keyboard. */
  refocus(): void { this.squares[this.focus]!.focus({ preventScroll: true }); }

  /** Where a square is on the screen: columns from the left and rows from the top. */
  spot(square: Square): { column: number; row: number } { return { column: this.column(square), row: this.row(square) }; }
  private column = (square: Square) => (this.bottom === 'white' ? square & 7 : 7 - (square & 7));
  private row = (square: Square) => (this.bottom === 'white' ? 7 - (square >> 3) : square >> 3);

  private place(node: HTMLElement, square: Square): void {
    node.style.transform = `translate(${this.column(square) * 100}%, ${this.row(square) * 100}%)`;
  }

  private paint(): void {
    const { position, last, legal } = this.view!;
    const checked = position.isCheck() ? position.board.kingOf(position.turn) : undefined;
    const targets = new Set(legal.filter((m) => m.move.from === this.selected).map((m) => m.uci.slice(2, 4)));
    this.squares.forEach((button, square) => {
      const name = makeSquare(square);
      const piece = position.board.get(square);
      button.classList.toggle('last', last?.from === square || last?.to === square);
      button.classList.toggle('check', checked === square);
      button.classList.toggle('selected', this.selected === square);
      button.classList.toggle('target', targets.has(name));
      button.classList.toggle('taken', targets.has(name) && !!piece);
      button.classList.toggle('yours', legal.some((m) => m.move.from === square));
      button.tabIndex = square === this.focus ? 0 : -1;
      const what = piece ? `${piece.color} ${piece.role}` : 'empty';
      button.setAttribute('aria-label', `${name}, ${what}${targets.has(name) ? ', can move here' : ''}`);
      button.setAttribute('aria-pressed', String(this.selected === square));
    });
  }

  private canMove(square: Square): boolean {
    return !!this.view?.legal.some((m) => m.move.from === square);
  }

  /** Plays the move if it is legal, asking first if a pawn is promoting. */
  private tryMove(from: Square, to: Square): boolean {
    const name = makeSquare(from) + makeSquare(to);
    const matches = this.view!.legal.filter((m) => m.uci.slice(0, 4) === name);
    if (matches.length === 0) return false;
    if (matches.length === 1) this.onMove(matches[0]!.uci);
    else this.askPromotion(name, to);
    return true;
  }

  private choose(square: Square): void {
    this.focus = square;
    if (this.selected !== undefined && this.selected !== square && this.tryMove(this.selected, square)) return;
    this.selected = this.canMove(square) && this.selected !== square ? square : undefined;
    this.paint();
  }

  private squareAt(event: PointerEvent): Square | undefined {
    const box = this.element.getBoundingClientRect();
    const column = Math.floor(((event.clientX - box.left) / box.width) * 8);
    const row = Math.floor(((event.clientY - box.top) / box.height) * 8);
    if (column < 0 || column > 7 || row < 0 || row > 7) return undefined;
    return this.bottom === 'white' ? (7 - row) * 8 + column : row * 8 + 7 - column;
  }

  private press(event: PointerEvent): void {
    if (event.button !== 0 || this.picker || !this.view) return;
    const square = this.squareAt(event);
    if (square === undefined) return;
    event.preventDefault();
    this.focus = square;
    this.squares[square]!.focus({ preventScroll: true });
    if (!this.canMove(square)) return this.choose(square);
    const wasSelected = this.selected === square;
    this.selected = square;
    this.focus = square;
    this.paint();
    const { node } = this.pieces.get(this.view.people.get(square)!)!;
    this.drag = { from: square, node, startX: event.clientX, startY: event.clientY, moved: false, wasSelected };
    this.element.setPointerCapture(event.pointerId);
  }

  private move(event: PointerEvent): void {
    const { drag } = this;
    if (!drag) return this.onInspect(this.squareAt(event));
    if (!drag.moved && Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) < 5) return;
    if (!drag.moved) this.onInspect(undefined);
    drag.moved = true;
    const box = this.element.getBoundingClientRect();
    const size = box.width / 8;
    drag.node.classList.add('dragging');
    drag.node.style.transform =
      `translate(${event.clientX - box.left - size / 2}px, ${event.clientY - box.top - size / 2}px)`;
  }

  private release(event: PointerEvent): void {
    const { drag } = this;
    if (!drag) return;
    const to = this.squareAt(event);
    if (!drag.moved) {
      this.drag = undefined;
      if (drag.wasSelected) this.choose(drag.from);
      return;
    }
    const played = to !== undefined && to !== drag.from && this.tryMove(drag.from, to);
    if (!played || this.picker) this.dropBack();
    this.drag = undefined;
  }

  private dropBack(): void {
    if (!this.drag) return;
    this.drag.node.classList.remove('dragging');
    this.place(this.drag.node, this.drag.from);
    this.drag = undefined;
  }

  private key(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      this.closePicker();
      this.selected = undefined;
      return this.paint();
    }
    if (this.picker || !this.view) return;
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      return this.choose(this.focus);
    }
    const step = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[event.key];
    if (!step) return;
    event.preventDefault();
    const column = Math.min(7, Math.max(0, this.column(this.focus) + step[0]!));
    const row = Math.min(7, Math.max(0, this.row(this.focus) + step[1]!));
    this.focus = this.bottom === 'white' ? (7 - row) * 8 + column : row * 8 + 7 - column;
    this.paint();
    this.squares[this.focus]!.focus();
  }

  private askPromotion(name: string, to: Square): void {
    const color = this.view!.position.turn;
    const options = PROMOTION_ROLES.map((role) => {
      const button = el('button', { type: 'button' }, el('img', { src: image(color, role), alt: '' }));
      button.setAttribute('aria-label', `Promote to ${role}`);
      button.onclick = () => this.onMove(name + roleToChar(role));
      return button;
    });
    this.picker = el('div', { class: 'promotion' }, ...options);
    this.picker.setAttribute('role', 'dialog');
    this.picker.setAttribute('aria-label', 'Choose a piece');
    this.picker.style.left = `${this.column(to) * 12.5}%`;
    this.picker.addEventListener('pointerdown', (event) => event.stopPropagation());
    const cover = el('div', { class: 'cover' }, this.picker);
    cover.addEventListener('pointerdown', (event) => {
      event.stopPropagation();
      this.closePicker();
      this.selected = undefined;
      this.paint();
    });
    this.element.append(cover);
    options[0]!.focus();
  }

  private closePicker(): void {
    this.picker?.parentElement?.remove();
    this.picker = undefined;
  }
}
