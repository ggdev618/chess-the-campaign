// The look test: one soldier, one patch of land, light and filter. Separate from the game.
import '@fontsource/alegreya-sans/latin-400.css';
import '../ui/app.css';
import './look.css';
import { uniform } from 'three/tsl';
import { Color, DirectionalLight, Group, HemisphereLight, PerspectiveCamera, Scene, Vector3, WebGPURenderer } from 'three/webgpu';
import { castle, flowers, grass, ground, groundHeight, haze, hills, river, sky, wheat, woods } from '../stage/land.ts';
import { BEATS_PER_SECOND, MOODS, beat, light, moveLight, type MoodName } from '../stage/light.ts';
import { Lantern } from '../stage/lantern.ts';
import { Soldier } from '../stage/soldier.ts';
import { Filter, type StyleName } from '../stage/filter.ts';
import { moonPool, onPaving, ruin } from '../stage/ruin.ts';
import { loadScans } from '../stage/scans.ts';
import { el } from '../ui/dom.ts';

interface View { name: string; from: [number, number, number]; at: [number, number, number]; fov: number; turn: number }
const VIEWS = {
  near: { name: 'Close', from: [0.75, 1.02, 2.75], at: [0.22, 1.12, 0], fov: 38, turn: -0.2 },
  wide: { name: 'Wide', from: [2.3, 0.95, 6.4], at: [-0.9, 1.75, 0], fov: 42, turn: -0.25 },
  back: { name: 'From behind', from: [0.95, 1.25, 3.3], at: [-0.32, 1.22, 0], fov: 42, turn: Math.PI + 0.12 },
  game: { name: 'Game camera', from: [0, 7.4, 8.6], at: [0, 0.4, 0], fov: 30, turn: Math.PI },
} satisfies Record<string, View>;
/** The same four, placed for the ruin. */
const RUIN_VIEWS: Record<keyof typeof VIEWS, View> = {
  near: { name: 'Close', from: [0.9, 1.15, 2.7], at: [0.1, 1.15, 0], fov: 38, turn: -0.35 },
  wide: { name: 'Wide', from: [3.2, 2.1, 10.2], at: [0.2, 2.1, -2], fov: 40, turn: Math.PI + 0.3 },
  back: { name: 'From behind', from: [0.8, 1.75, 7.3], at: [0.22, 1.28, -1], fov: 35, turn: Math.PI + 0.42 },
  game: { name: 'Game camera', from: [0, 7.4, 8.6], at: [0, 0.4, 0], fov: 34, turn: Math.PI },
};
type ViewName = keyof typeof VIEWS;

const asked = new URLSearchParams(location.search);
const main = document.querySelector<HTMLElement>('#look')!;
const pick = <T extends string>(name: string, choices: Record<T, unknown>, otherwise: T): T => {
  const value = asked.get(name);
  return value && value in choices ? (value as T) : otherwise;
};
let mood = pick<MoodName>('light', MOODS, 'dusk');
let view = pick<ViewName>('view', VIEWS, 'back');
let style = pick<StyleName>('style', { plain: 1, painted: 1 }, 'painted');
const viewNow = (): View => (style === 'painted' ? RUIN_VIEWS : VIEWS)[view];

const renderer = new WebGPURenderer({ antialias: false, forceWebGL: asked.has('webgl') });
await renderer.init();
renderer.shadowMap.enabled = true;
main.append(renderer.domElement);

const scene = new Scene();
scene.fogNode = haze();
const ground0 = groundHeight(0, 0);

/** One place with its soldier and lantern. Built the first time it is needed. */
interface Place { all: Group; soldiers: Soldier[]; lantern: Lantern }
async function field(): Promise<Place> {
  const far = castle();
  far.position.set(-112, 8, -205);
  far.scale.setScalar(1.25);
  const soldier = new Soldier();
  soldier.position.y = ground0;
  /** More soldiers, as they would stand on a board, to see whether the computer can keep up. */
  const crowd = Array.from({ length: Number(asked.get('crowd') ?? 0) }, (_, i) => {
    const one = new Soldier();
    one.position.set((i % 8) * 1.6 - 5.6, 0, -2 - Math.floor(i / 8) * 1.6);
    one.position.y = groundHeight(one.position.x, one.position.z);
    return one;
  });
  const lantern = new Lantern(0.86, 0.12);
  const all = new Group();
  all.add(sky(), ground(), grass(), wheat(), flowers(), hills(), woods(), river(), far, soldier, ...crowd, lantern);
  return { all, soldiers: [soldier, ...crowd], lantern };
}
async function gateway(): Promise<Place> {
  const cloth = async (name: string) => new Int16Array(await (await fetch(`${import.meta.env.BASE_URL}shapes/${name}.bin`)).arrayBuffer());
  const [scans, cloak, hood] = await Promise.all([loadScans(), cloth('cloak'), cloth('hood')]);
  const soldier = new Soldier({ cloak, hood });
  soldier.position.y = ground0 + 0.07;
  const lantern = new Lantern(1.5, -1.55, true);
  const all = new Group();
  const clear = (x: number, z: number, chance: number) => !onPaving(x, z, 0.02) && !(Math.abs(x) < 2.8 && z < 0 && z > -4.4) && chance > 0.1;
  all.add(sky(), ground(), hills(), grass({ count: 60_000, reach: 26, size: 0.62, where: clear }), ruin(scans), soldier, lantern);
  return { all, soldiers: [soldier], lantern };
}
const waiting = el('p', { class: 'look-waiting', textContent: 'Setting the scene…' });
main.append(waiting);
const places: Partial<Record<StyleName, Promise<Place>>> = {};
const built: Place[] = [];
let place: Place;
async function goTo(): Promise<void> {
  const wanted = style;
  waiting.hidden = Boolean(places[wanted]);
  const next = await (places[wanted] ??= wanted === 'painted' ? gateway() : field());
  waiting.hidden = true;
  if (wanted !== style) return;
  place = next;
  filter.style = wanted;
  if (!built.includes(place)) built.push(place);
  for (const each of built) each.all.visible = each === place;
  if (!place.all.parent) scene.add(place.all);
  moon.visible = wanted === 'painted';
  sun.visible = !moon.visible;
}

const sun = new DirectionalLight();
sun.castShadow = true;
sun.shadow.mapSize.set(4096, 4096);
Object.assign(sun.shadow.camera, { left: -3, right: 3, top: 3, bottom: -3, near: 1, far: 30 });
sun.shadow.bias = -0.0006;
sun.shadow.normalBias = 0.012;
const around = new HemisphereLight();
/** The ruin has its own light, which falls off away from the doorway. */
const moon = new DirectionalLight();
const moonColor = uniform(new Color());
Object.assign(moon, { colorNode: moonColor.mul(moonPool()) });
moon.castShadow = true;
// Nothing moves between beats, so neither do the shadows.
moon.shadow.autoUpdate = false;
moon.shadow.mapSize.set(3072, 3072);
Object.assign(moon.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, near: 1, far: 40 });
moon.shadow.bias = -0.0008;
moon.shadow.normalBias = 0.02;
scene.add(moon, moon.target, sun, sun.target, around);

const camera = new PerspectiveCamera(40, 1, 0.1, 1200);
const filter = new Filter(renderer, scene, camera);
await goTo();

/** Goes down when the computer can't keep up, so that the picture gets softer instead of jerky. */
let fineness = 1;
let slow = 0;
function fit(): void {
  const { innerWidth: w, innerHeight: h } = window;
  renderer.setPixelRatio(Math.min(devicePixelRatio, Math.max(1, 1300 / h)) * fineness);
  renderer.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
addEventListener('resize', fit);
fit();

const from = new Vector3(...viewNow().from);
const at = new Vector3(...viewNow().at);
let fov = viewNow().fov;
const wantFrom = new Vector3();
const wantAt = new Vector3();
function moveCamera(time: number, share: number): void {
  const goal = viewNow();
  from.lerp(wantFrom.set(...goal.from), share);
  at.lerp(wantAt.set(...goal.at), share);
  fov += (goal.fov - fov) * share;
  const [first] = place.soldiers;
  first!.rotation.y += (goal.turn - first!.rotation.y) * share;
  // On a tall window, step back so that the soldier still fits.
  const back = Math.max(1, 1.05 / camera.aspect);
  camera.position.copy(from).sub(at).multiplyScalar(back).add(at);
  camera.position.x += Math.sin(time * 0.13) * 0.09 * from.length() * 0.3;
  camera.position.y += Math.sin(time * 0.19) * 0.02 * from.length() * 0.3;
  camera.lookAt(at);
  if (camera.fov !== fov) {
    camera.fov = fov;
    camera.updateProjectionMatrix();
  }
}
function shine(share: number): void {
  moveLight(style === 'painted' ? 'night' : mood, share);
  moonColor.value.copy(light.sun.value).multiplyScalar(light.sunPower.value);
  moon.position.copy(light.sunFrom.value).multiplyScalar(18);
  sun.color.copy(light.sun.value);
  sun.intensity = light.sunPower.value;
  sun.position.copy(light.sunFrom.value).multiplyScalar(12);
  around.color.copy(light.fromSky.value);
  around.groundColor.copy(light.fromGround.value);
  around.intensity = light.skyPower.value * 2;
}

const speed = el('p', { class: 'look-note' });
let start: number | undefined;
let last = 0;
let frames = 0;
let counted = 0;
const held = asked.has('time') ? Number(asked.get('time')) : undefined;
function draw(now: number): void {
  start ??= now;
  const time = held ?? (now - start) / 1000;
  const passed = Math.min(0.1, (now - last) / 1000);
  last = now;
  const share = held === undefined ? 1 - Math.exp(-passed * 2.6) : 1;
  const step = Math.floor(time * BEATS_PER_SECOND) / BEATS_PER_SECOND;
  if (step !== beat.value || held !== undefined) {
    beat.value = step;
    moon.shadow.needsUpdate = true;
    place.soldiers.forEach((one, i) => one.pose(step + i * 1.7));
    place.lantern.swing(step);
  }
  shine(share);
  moveCamera(time, share);
  filter.render();
  frames++;
  if (now - counted > 1000) {
    slow = held === undefined && (frames * 1000) / (now - counted) < 50 ? slow + 1 : 0;
    if (slow === 3 && fineness > 0.55 && !asked.has('probe')) {
      fineness *= 0.85;
      slow = 0;
      fit();
    }
    speed.textContent = `${Math.round((frames * 1000) / (now - counted))} frames a second`;
    main.dataset.frames = String(Number(main.dataset.frames ?? 0) + frames);
    [frames, counted] = [0, now];
  }
}
shine(1);
moveCamera(held ?? 0, 1);

function choices<T extends string>(label: string, names: Record<T, string>, now: () => T, choose: (name: T) => void): HTMLElement {
  const buttons = (Object.entries(names) as [T, string][]).map(([name, text]) =>
    el('button', { type: 'button', textContent: text, onclick: () => { choose(name); show(); } }));
  const show = () => buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(Object.keys(names)[i] === now())));
  show();
  return el('fieldset', {}, el('legend', { class: 'visually-hidden', textContent: label }), ...buttons);
}
const lights = choices<MoodName>('Light', { dawn: 'Dawn', storm: 'Storm', dusk: 'Dusk' } as Record<MoodName, string>, () => mood, (name) => { mood = name; });
lights.hidden = style === 'painted';
document.body.append(
  el('div', { class: 'look-controls' },
    choices<StyleName>('Picture', { painted: 'Moonlit ruin', plain: 'Plain 3D' }, () => style, async (name) => {
      style = name;
      lights.hidden = name === 'painted';
      await goTo();
      shine(1);
      moveCamera((performance.now() - (start ?? 0)) / 1000, 1);
    }),
    choices('Camera', { back: 'From behind', near: 'Close', wide: 'Wide', game: 'Game camera' }, () => view, (name) => { view = name; }),
    lights,
  ),
  speed,
);
if (asked.has('bare')) document.body.classList.add('look-hidden');
// For measuring from outside.
if (asked.has('probe')) Object.assign(window, { look: { scene, renderer, filter } });
main.dataset.engine = (renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend ? 'webgpu' : 'webgl';
await renderer.setAnimationLoop(draw);
