// The window beside the board. Give it a scene and it plays it, then holds the end of it,
// still breathing, until the next one.
import { uniform } from 'three/tsl';
import { Color, DirectionalLight, Group, HemisphereLight, Mesh, PerspectiveCamera, Scene as World, Vector3, WebGPURenderer } from 'three/webgpu';
import type { Role } from 'chessops/types';
import { seeded } from '../random.ts';
import type { Near, Scene } from '../story/scene.ts';
import { Actor } from './actor.ts';
import { Filter } from './filter.ts';
import { groundHeight, haze } from './land.ts';
import { Lantern } from './lantern.ts';
import { beat, BEATS_PER_SECOND, light, moveLight } from './light.ts';
import { NAMES, PLACES, type Place, type SetName } from './places.ts';
import { arrow, grave, portcullis, standard } from './props.ts';
import { moonPool } from './ruin.ts';
import { loadScans, type Scans } from './scans.ts';
import { comeIn, setOf, shoot, type Part, type Prop, type Shot, type View } from './shots.ts';
import { Soldier } from './soldier.ts';

/** To black and back: quickly in one place, slowly from one place to another, so that you know you have moved. */
const FADE = { same: { out: 220, black: 60 }, other: { out: 520, black: 420 } };
/** The least and the most of the screen's own sharpness that is drawn. */
const [COARSEST, FULL] = [0.72, 1];
const STEP = 0.87;
/** Everyone who may be needed, the likeliest first. */
const CAST: [Role, number][] = [['king', 1], ['pawn', 2], ['knight', 2], ['bishop', 1], ['queen', 1], ['rook', 1]];
const pause = (ms = 0) => new Promise<void>((done) => { setTimeout(done, ms); });

export interface StageOptions {
  webgl?: boolean;
  /** For checks: show each scene at this moment and hold it there. */
  heldAt?: number;
  place?: SetName;
}

export class Stage {
  readonly canvas: HTMLCanvasElement;
  /** How many pictures have been drawn, and how fast lately. */
  drawn = 0;
  framesPerSecond = 0;
  private readonly renderer: WebGPURenderer;
  private readonly world = new World();
  private readonly camera = new PerspectiveCamera(35, 1.6, 0.1, 1200);
  private readonly filter: Filter;
  private readonly moon = new DirectionalLight();
  private readonly moonColor = uniform(new Color());
  private readonly around = new HemisphereLight();
  private readonly lantern = new Lantern(0, 0, true);
  private readonly scans: Scans;
  private readonly cloth: { cape: Int16Array; hood: Int16Array };
  private readonly options: StageOptions;
  private readonly places = new Map<SetName, Place>();
  private readonly wardrobe = new Map<string, Soldier>();
  private place: Place | undefined;
  private random: () => number = seeded(1);
  private shot: Shot | undefined;
  private actors: Actor[] = [];
  /** How long the scene now showing lasts: long enough to read its words. */
  private lasts = 0;
  private readonly things = new Map<string, Group[]>();
  private placed: { prop: Prop; thing: Group }[] = [];
  private bearer: Soldier | undefined;
  /** A remembered scene starts this far in. */
  private skipped = 0;
  /** When the scene now showing began. */
  private began = 0;
  private finish: () => void = () => {};
  private seen: () => void = () => {};
  private turn = 0;
  private fineness = 1;
  private readonly still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  /** While the window is growing the last picture is stretched. Drawing it anew at every size on the way would stutter. */
  private readonly size = new ResizeObserver(() => { clearTimeout(this.sizing); this.sizing = setTimeout(() => this.fit(), this.drawn ? 90 : 0); });
  private sizing: ReturnType<typeof setTimeout> | undefined;

  static async open(options: StageOptions = {}): Promise<Stage> {
    const cloth = async (name: string) => new Int16Array(await (await fetch(`${import.meta.env.BASE_URL}shapes/${name}.bin`)).arrayBuffer());
    const renderer = new WebGPURenderer({ antialias: false, forceWebGL: options.webgl ?? false });
    const [scans, cape, hood] = await Promise.all([loadScans(), cloth('cape'), cloth('hood'), renderer.init()]);
    const stage = new Stage(renderer, scans, { cape, hood }, options);
    await stage.ready();
    return stage;
  }

  private constructor(renderer: WebGPURenderer, scans: Scans, cloth: Stage['cloth'], options: StageOptions) {
    this.renderer = renderer;
    this.scans = scans;
    this.cloth = cloth;
    this.options = options;
    this.canvas = renderer.domElement;
    this.canvas.dataset.engine = (renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend ? 'webgpu' : 'webgl';
    renderer.shadowMap.enabled = true;
    const { world, moon } = this;
    world.fogNode = haze();
    Object.assign(moon, { colorNode: this.moonColor.mul(moonPool()) });
    moon.castShadow = true;
    // Once a scene is holding nothing moves between beats, so neither do the shadows.
    moon.shadow.autoUpdate = false;
    moon.shadow.mapSize.set(3072, 3072);
    Object.assign(moon.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, near: 1, far: 40 });
    moon.shadow.bias = -0.0008;
    moon.shadow.normalBias = 0.02;
    world.add(moon, moon.target, this.around, this.lantern);
    this.filter = new Filter(renderer, world, this.camera);
    this.filter.style = 'painted';
    this.size.observe(this.canvas);
  }

  /** Builds the first place and the people, a piece at a time so that the page stays awake. */
  private async ready(): Promise<void> {
    this.go(this.options.place ?? NAMES[0]!);
    await pause();
    for (const [role] of CAST) {
      for (const yours of [true, false]) {
        this.dress(role, yours, 0);
        await pause();
      }
    }
    void this.renderer.setAnimationLoop((now: number) => this.draw(now));
    void this.prepare();
  }
  /**
   * The rest is made ready when a short wait can't be seen: before the first scene, while the story
   * so far is being read, or while a finished scene is holding.
   */
  private async prepare(): Promise<void> {
    if (this.options.place) return;
    for (const name of NAMES) {
      while (this.shot && !this.settled) await pause(100);
      this.build(name);
      await pause(60);
    }
    for (const name of NAMES) {
      while (!this.settled) await pause(100);
      const place = this.build(name);
      if (place !== this.place) await this.warm(place);
    }
  }
  /** Draws a place one piece at a time, too small to see, so that the graphics card has all of it before it's needed. */
  private async warm(place: Place): Promise<void> {
    const parts: Mesh[] = [];
    place.all.traverse((one) => { if (one instanceof Mesh) parts.push(one); });
    const before = parts.map((one) => ({ visible: one.visible, culled: one.frustumCulled }));
    const speck = new Group();
    speck.scale.setScalar(1e-4);
    speck.position.y = -3;
    for (const one of parts) Object.assign(one, { visible: false, frustumCulled: false });
    speck.add(place.all);
    this.world.add(speck);
    this.cancelWarming = () => {
      parts.forEach((one, i) => { one.visible = before[i]!.visible; one.frustumCulled = before[i]!.culled; });
      speck.removeFromParent();
      if (place.all.parent === speck) place.all.removeFromParent();
      this.cancelWarming = () => {};
    };
    const stop = this.cancelWarming;
    for (const one of parts) {
      while (!this.settled && this.cancelWarming === stop) await pause(100);
      if (this.cancelWarming !== stop) return;
      one.visible = true;
      this.changed = true;
      const { drawn } = this;
      while (this.drawn === drawn && this.cancelWarming === stop) await pause(10);
      one.visible = false;
    }
    if (this.cancelWarming === stop) stop();
  }
  private cancelWarming: () => void = () => {};
  /** Whether the scene now showing has come to rest. */
  private settled = false;

  /** Starts a new game. The same seed gives the same cameras. */
  begin(seed: number): void {
    this.random = seeded(seed ^ 0x57a6e);
    this.shot = undefined;
  }

  /**
   * Plays a scene for at least this many seconds. `lead` of them are for saying why. The promise is kept when it is over, or when it
   * gives way to another. `seen` is called when there is something to see.
   */
  async show(scene: Scene, seconds = 0, lead = 0, seen: () => void = () => {}): Promise<void> {
    const turn = ++this.turn;
    this.finish();
    this.settled = false;
    const next = this.options.place ?? setOf(scene);
    const fade = this.place === this.places.get(next) && !scene.past === !this.canvas.classList.contains('past') ? FADE.same : FADE.other;
    this.canvas.style.transitionDuration = `${fade.out}ms`;
    this.canvas.classList.add('dark');
    if (this.options.heldAt === undefined) await pause(fade.out + fade.black);
    if (turn !== this.turn) return;
    this.canvas.classList.toggle('past', !!scene.past);
    const place = this.go(next);
    const shot = shoot(scene, this.random, place.wide, lead, place.floor, place.lane);
    this.skipped = this.options.heldAt !== undefined ? 0 : (scene.past && shot.blow) || comeIn(shot, lead);
    const props = [...shot.props ?? []];
    const parts = [...shot.parts];
    if (!shot.alone && place.back !== undefined) this.neighbours(scene.around ?? [], place.back, parts, props);
    for (const one of this.wardrobe.values()) one.visible = false;
    const used = new Map<string, number>();
    this.bearer = undefined;
    this.actors = parts.map((part, i) => {
      const key = `${part.person.role} ${part.person.yours}`;
      const nth = used.get(key) ?? 0;
      used.set(key, nth + 1);
      const soldier = this.dress(part.person.role, part.person.yours, nth);
      if (part.lit) this.bearer = soldier;
      return new Actor(soldier, part, place.floor, i * 1.7);
    });
    this.setOut(props, place);
    // Near a face it would blind the camera, but a dungeon has no other light.
    this.lantern.as(this.bearer ? (place === this.places.get('dungeon') ? 'lantern' : 'carried') : place.fire ? 'fire' : 'lantern');
    if (!this.bearer) this.putLantern(place);
    this.shot = shot;
    this.began = Infinity;
    this.seen = seen;
    this.lasts = this.still || this.options.heldAt !== undefined ? Math.max(0.3, seconds) : Math.max(shot.length, seconds + this.skipped);
    await new Promise<void>((done) => {
      this.finish = () => { this.finish = () => {}; done(); };
      // By the clock and not by the picture, so a hidden page can't hold up the game.
      setTimeout(() => { if (turn === this.turn) this.finish(); }, (this.lasts - this.skipped) * 1000 + 250);
    });
  }

  /** Whoever else is there on the board stands behind, on the same side of the scene as on the board. */
  private neighbours(around: Near[], back: number, parts: Part[], props: Prop[]): void {
    const taken = parts.flatMap((part) => [part.at, ...part.steps.flatMap(({ to }) => (to ? [to] : []))]).filter(([x]) => Math.abs(x) < 4);
    for (const { person, ahead, right, dead } of around) {
      let [x, z] = [ahead * 2.7 + right * 0.55 + (ahead ? 0 : 0.8), Math.max(back, -1.7 - Math.abs(right) * 1.5)];
      for (let tries = 0; tries < 8 && taken.some(([a, b]) => Math.hypot(a - x, b - z) < 1.15); tries++) x += (x < 0 ? -1 : 1) * 0.75;
      taken.push([x, z]);
      if (dead) props.push({ what: 'grave', black: !person.yours, at: [x, z] });
      else parts.push({ person, at: [x, z], face: Math.atan2(person.yours ? 1 : -1, 0.55), stance: person.role === 'king' ? 'still' : 'stand', steps: [] });
    }
  }
  private setOut(props: Prop[], place: Place): void {
    for (const { thing } of this.placed) thing.visible = false;
    const used = new Map<string, number>();
    this.placed = props.map((prop) => {
      const key = `${prop.what} ${prop.black}`;
      const nth = used.get(key) ?? 0;
      used.set(key, nth + 1);
      const list = this.things.get(key) ?? [];
      this.things.set(key, list);
      const thing = list[nth] ??= { grave, standard, arrow, portcullis }[prop.what](prop.black);
      if (!thing.parent) this.world.add(thing);
      if (prop.what !== 'arrow') {
        const [x, z] = prop.at;
        thing.position.set(x, place.floor(x, z), z);
        if (prop.what === 'grave') thing.rotation.y = 0.35 * Math.sin(x * 5 + z);
      }
      thing.visible = !prop.since;
      return { prop, thing };
    });
  }
  private moveThings(at: number): void {
    for (const { prop, thing } of this.placed) {
      thing.visible = (prop.what === 'portcullis' || at >= (prop.since ?? 0)) && !(prop.what === 'arrow' && at > (prop.until ?? Infinity));
      if (prop.what === 'portcullis') {
        // It drops, and shakes once where it lands.
        const p = Math.min(1, Math.max(0, (at - prop.since) / prop.over));
        const after = at - prop.since - prop.over;
        thing.position.y = 3.35 * (1 - p * p) + (after > 0 && after < 0.25 ? 0.07 * Math.sin((after / 0.25) * Math.PI) : 0);
      }
      if (prop.what !== 'arrow') continue;
      const [from, to] = [new Vector3(...prop.from), new Vector3(...prop.to)];
      thing.position.lerpVectors(from, to, Math.min(1, Math.max(0, (at - prop.since) / prop.over)));
      thing.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), to.sub(from).normalize());
    }
  }

  /** Jumps to the end of the scene. */
  skip(): void {
    if (this.shot) this.began = -1e9;
    this.finish();
  }

  private build(name: SetName): Place {
    const found = this.places.get(name) ?? PLACES[name](this.scans);
    this.places.set(name, found);
    return found;
  }
  private go(name: SetName): Place {
    const place = this.build(name);
    if (place === this.place) return place;
    this.cancelWarming();
    this.place?.all.removeFromParent();
    this.place = place;
    this.world.add(place.all);
    this.shine(place);
    return place;
  }
  private putLantern(place: Place): void {
    const [x, z] = place.lantern;
    this.lantern.position.set(x, place === this.places.get('gate') ? groundHeight(x, z) : place.floor(x, z), z);
  }
  private shine({ mood }: Place): void {
    moveLight(mood);
    this.moonColor.value.copy(light.sun.value).multiplyScalar(light.sunPower.value);
    this.moon.position.copy(light.sunFrom.value).multiplyScalar(18);
    this.around.color.copy(light.fromSky.value);
    this.around.groundColor.copy(light.fromGround.value);
    this.around.intensity = light.skyPower.value * 2;
  }
  private dress(role: Role, yours: boolean, nth: number): Soldier {
    const key = `${role} ${yours} ${nth}`;
    let one = this.wardrobe.get(key);
    if (!one) {
      one = new Soldier(undefined, { role, black: !yours, ...this.cloth });
      one.visible = false;
      this.wardrobe.set(key, one);
      this.world.add(one);
    }
    return one;
  }

  private fit(): void {
    const { clientWidth: w, clientHeight: h } = this.canvas;
    if (!w || !h) return;
    this.renderer.setPixelRatio(devicePixelRatio * this.fineness);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.changed = true;
  }
  private changed = true;

  private readonly eye = new Vector3();
  private readonly target = new Vector3();
  private aim([a, b]: [View, View], share: number): void {
    const { camera, eye, target } = this;
    target.set(...a.at).lerp(eye.set(...b.at), share);
    eye.set(...a.from).lerp(new Vector3(...b.from), share);
    // A narrow window steps back, so that nobody is cut off.
    const wide = Math.max(1, 1.55 / camera.aspect);
    camera.position.copy(eye).sub(target).multiplyScalar(wide).add(target);
    camera.lookAt(target);
    const fov = a.fov + (b.fov - a.fov) * share;
    if (camera.fov !== fov) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
  }

  private start: number | undefined;
  private slow = 0;
  private swung = -1;
  private counted = { since: 0, frames: 0 };
  private draw(now: number): void {
    const { shot } = this;
    if (!shot || !this.canvas.isConnected) return;
    this.start ??= now;
    const first = this.began === Infinity;
    const { heldAt } = this.options;
    const time = first ? this.skipped : (now - this.began) / 1000;
    const at = heldAt ?? (this.still ? 1e6 : time);
    const world = heldAt ?? (now - this.start) / 1000;
    const step = Math.floor(world * BEATS_PER_SECOND) / BEATS_PER_SECOND;
    const settled = !first && at > this.lasts + 1.2;
    this.settled = settled;
    // Once a scene is holding, only the beats are drawn. It saves the battery and leaves the computer free to play chess.
    if (settled && step === beat.value && !first && !this.changed) { this.counted = { since: now, frames: 0 }; return; }
    // While a scene plays everybody moves in every picture, as smoothly as the camera does. Only a scene that is holding keeps to the beats.
    const moment = settled ? step : world;
    beat.value = moment;
    this.moon.shadow.needsUpdate = true;
    for (const actor of this.actors) actor.play(at, moment);
    this.moveThings(at);
    if (this.bearer) {
      this.bearer.hand(this.lantern.position);
      this.lantern.position.y -= 0.53;
    }
    // Its own shadows cost the most, so they keep to the beats.
    if (step !== this.swung || first || this.changed) this.lantern.swing(this.swung = step);
    this.changed = false;
    const now_ = Math.max(0, shot.cuts.findLastIndex(([since]) => at >= since));
    const [since, start, end] = shot.cuts[now_]!;
    const until = shot.cuts[now_ + 1]?.[0] ?? this.lasts + 1.2;
    const p = Math.min(1, (at - since) / Math.max(0.1, until - since));
    this.aim([start, end], shot.cuts[now_ + 1] ? p : 1 - (1 - p) ** 1.6);
    this.canvas.classList.toggle('dim', shot.dip !== undefined && Math.abs(at - shot.dip) < 0.22);
    this.filter.render();
    this.drawn++;
    if (first) {
      // The first picture can take a moment, so the clock starts after it.
      this.began = performance.now() - this.skipped * 1000;
      this.canvas.classList.remove('dark');
      this.seen();
      this.counted = { since: performance.now(), frames: 0 };
      return;
    }
    this.counted.frames++;
    if (now - this.counted.since < 1000) return;
    this.framesPerSecond = Math.round((this.counted.frames * 1000) / (now - this.counted.since));
    this.counted = { since: now, frames: 0 };
    if (heldAt !== undefined || settled) return;
    // Coarser only while it can't keep up. One slow second means nothing: a new place is always slow at first.
    this.slow = this.framesPerSecond < 45 ? this.slow + 1 : 0;
    this.quick = this.framesPerSecond >= 57 ? this.quick + 1 : 0;
    if (this.slow >= 3 && this.fineness > COARSEST) {
      // What was too much once isn't tried again for a while.
      this.patience = Math.min(120, this.patience * 2);
      this.sharpen(this.fineness * STEP);
    } else if (this.quick >= this.patience && this.fineness < FULL) this.sharpen(this.fineness / STEP);
  }
  private quick = 0;
  private patience = 5;
  private sharpen(to: number): void {
    this.fineness = Math.min(FULL, Math.max(COARSEST, to));
    this.slow = this.quick = 0;
    this.fit();
  }
}
