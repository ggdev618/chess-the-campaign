// The valley, drawn on the board: a pattern for each place, a line around it, and its name.
import type { Square } from 'chessops/types';
import { groundOf, words, type Ground } from '../story/map.ts';

const SVG = 'http://www.w3.org/2000/svg';
function draw(tag: string, props: Record<string, string | number>, ...children: Node[]): SVGElement {
  const node = document.createElementNS(SVG, tag);
  for (const [key, value] of Object.entries(props)) node.setAttribute(key, String(value));
  node.append(...children);
  return node;
}

/** Small drawings, each for one square, 100 wide and 100 high. */
const PATTERNS: Record<string, string> = {
  water: 'M0 22q12.5-10 25 0t25 0 25 0 25 0M0 50q12.5-10 25 0t25 0 25 0 25 0M0 78q12.5-10 25 0t25 0 25 0 25 0',
  wheat: 'M20 96V62m0 12-7-8m7 8 7-8m-7-1-6-8m6 8 6-8M50 60V26m0 12-7-8m7 8 7-8m-7-1-6-8m6 8 6-8M80 96V62m0 12-7-8m7 8 7-8m-7-1-6-8m6 8 6-8',
  trees: 'M24 92V80M8 80h32L24 54zM12 64h24L24 40zM74 58V46M58 46h32L74 20zM62 30h24L74 6z',
  ruins: 'M12 92V60l14-14 9 9M35 92V66M12 92h26M60 50V24l10 8 6-12 12 12v18M60 50h28M70 50V40h8v10',
  bricks: 'M0 25h100M0 50h100M0 75h100M0 0h100M25 0v25M75 0v25M50 25v25M0 25v25M100 25v25M25 50v25M75 50v25M50 75v25M0 75v25M100 75v25',
  tents: 'M8 90 30 52l22 38zM30 52v38M54 48 74 14l20 34zM74 14v34',
  paving: 'M0 0 100 100M100 0 0 100M50 0 0 50l50 50 50-50z',
};
const PATTERN: Record<Ground, keyof typeof PATTERNS> = {
  river: 'water', wheat: 'wheat', woods: 'trees', village: 'ruins', gate: 'bricks', camp: 'tents',
  yourRiverTower: 'bricks', yourForestTower: 'bricks', theirRiverTower: 'bricks', theirForestTower: 'bricks', yourPalace: 'paving', theirPalace: 'paving',
};

/** The places are the same on the screen for either colour, so White's own view will do. */
const at = (x: number, y: number): Ground => groundOf((7 - y) * 8 + x as Square, 'white');

export class ValleyMap {
  readonly element: SVGElement;
  private readonly groups = new Map<Ground, SVGElement>();

  constructor() {
    const patterns = Object.entries(PATTERNS).map(([name, d]) => draw('pattern', { id: `map-${name}`, width: 100, height: 100, patternUnits: 'userSpaceOnUse' }, draw('path', { d })));
    const squares = new Map<Ground, [x: number, y: number][]>();
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) squares.set(at(x, y), [...squares.get(at(x, y)) ?? [], [x, y]]);
    for (const [ground, all] of squares) {
      const edges = all.flatMap(([x, y]) => [
        ...(y === 0 || at(x, y - 1) !== ground ? [`M${x * 100} ${y * 100}h100`] : []), ...(y === 7 || at(x, y + 1) !== ground ? [`M${x * 100} ${y * 100 + 100}h100`] : []),
        ...(x === 0 || at(x - 1, y) !== ground ? [`M${x * 100} ${y * 100}v100`] : []), ...(x === 7 || at(x + 1, y) !== ground ? [`M${x * 100 + 100} ${y * 100}v100`] : []),
      ]).join('');
      const [left, right] = [Math.min(...all.map(([x]) => x)), Math.max(...all.map(([x]) => x)) + 1];
      const bottom = Math.max(...all.map(([, y]) => y)) + 1;
      const name = draw('text', { x: (left + right) * 50, y: bottom * 100 - 5, 'text-anchor': 'middle' });
      name.textContent = words(ground).place.replace(/^the /, '');
      this.groups.set(ground, draw('g', { class: 'place', 'data-place': ground },
        ...all.map(([x, y]) => draw('rect', { x: x * 100, y: y * 100, width: 100, height: 100, fill: `url(#map-${PATTERN[ground]})` })),
        ...all.map(([x, y]) => draw('rect', { class: 'shade', x: x * 100, y: y * 100, width: 100, height: 100 })),
        draw('path', { class: 'edge', d: edges }), name));
    }
    this.element = draw('svg', { class: 'valley-map', viewBox: '0 0 800 800', 'aria-hidden': 'true' }, draw('defs', {}, ...patterns), ...this.groups.values());
  }

  /** Lights up where the story is, and the place it reaches into. Without either, nothing stands out. */
  light(here?: Ground, beyond?: Ground): void {
    this.element.classList.toggle('lit', !!here);
    for (const [ground, group] of this.groups) {
      group.classList.toggle('here', ground === here);
      group.classList.toggle('beyond', ground === beyond);
      // The brightest edges are drawn last, over their neighbours'.
      if (ground === here) this.element.append(group);
    }
  }
}
