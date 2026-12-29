// The window beside the board. Give it a scene and it plays it, then holds the end of it,
// still breathing, until the next one.
import { uniform } from 'three/tsl';
import { Color, DirectionalLight, Group, HemisphereLight, InstancedMesh, Mesh, PerspectiveCamera, Scene as World, Vector3, WebGPURenderer } from 'three/webgpu';
import type { Role } from 'chessops/types';
import { seeded } from '../random.ts';
import type { Near, Scene } from '../story/scene.ts';
import { Actor } from './actor.ts';
import { Filter } from './filter.ts';
import { groundHeight } from './land.ts';
import { LAMPLIT, Lantern } from './lantern.ts';
import { beat, BEATS_PER_SECOND, light, MOODS, setLight } from './light.ts';
import { NAMES, PLACES, type Place, type SetName } from './places.ts';
import { arrow, grave, portcullis, standard } from './props.ts';
import { loadScans, type Scans } from './scans.ts';
import { comeIn, setOf, shoot, type Cut, type Part, type Prop, type Shot } from './shots.ts';
import { hang, haze, loadSky, sunThrough } from './sky.ts';
import { loadPeople, type People } from './person.ts';
import { Soldier } from './soldier.ts';

/** To black and back: quickly in one place, slowly from one place to another, so that you know you have moved. */
const FADE = { same: { out: 220, black: 60 }, other: { out: 520, black: 420 } };
/** The least and the most of the screen's own sharpness that is drawn. */
const [COARSEST, FULL] = [0.55, 1];
/** More than this many points can hardly be told apart, and they cost as much as all the others. */
const POINTS = 3_600_000;
/** Where the browser keeps what this computer can manage. */
const SHARPNESS = 'sharpness';
const STEP = 0.87;
/** How long the camera takes from one shot into the next, in seconds. */
const GLIDE = 3.2;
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
  private readonly sun = new DirectionalLight();
  private readonly sunColor = uniform(new Color());
  private readonly around = new HemisphereLight();
  private readonly lantern = new Lantern(0, 0, true);
  private readonly scans: Scans;
  private readonly people: People;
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
    const renderer = new WebGPURenderer({ antialias: false, forceWebGL: options.webgl ?? false });
    const [scans, people] = await Promise.all([loadScans(), loadPeople(), renderer.init()]);
    const stage = new Stage(renderer, scans, people, options);
    await stage.ready();
    return stage;
  }

  private constructor(renderer: WebGPURenderer, scans: Scans, people: People, options: StageOptions) {
    this.renderer = renderer;
    this.scans = scans;
    this.people = people;
    this.options = options;
    this.canvas = renderer.domElement;
    this.canvas.dataset.engine = (renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend ? 'webgpu' : 'webgl';
    renderer.shadowMap.enabled = true;
    const { world, sun } = this;
    world.fogNode = haze();
    Object.assign(sun, { colorNode: this.sunColor.mul(sunThrough()) });
    sun.castShadow = true;
    // Once a scene is holding nothing moves between beats, so neither do the shadows.
    sun.shadow.autoUpdate = false;
    sun.shadow.mapSize.set(4096, 4096);
    sun.shadow.bias = -0.0006;
    sun.shadow.normalBias = 0.03;
    world.add(sun, sun.target, this.around, this.lantern);
    this.filter = new Filter(renderer, world, this.camera);
    try { this.fineness = this.wanted = Math.min(FULL, Math.max(COARSEST, Number(localStorage.getItem(SHARPNESS)) || STEP)); } catch { /* A little less than full, then. */ }
    this.size.observe(this.canvas);
  }

  /** Builds the first place and the people, a piece at a time so that the page stays awake. */
  private async ready(): Promise<void> {
    await this.air(this.go(this.options.place ?? NAMES[0]!));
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
      if (place === this.place) continue;
      await this.air(place);
      await this.warm(place);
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
    this.sharpen();
    const place = this.go(next);
    await this.air(place);
    if (turn !== this.turn) return;
    const shot = shoot(scene, this.random, place.wide, lead, place.floor, place.lane);
    this.skipped = this.options.heldAt !== undefined ? 0 : (scene.past && shot.blow) || comeIn(shot, lead);
    const props = [...shot.props ?? []];
    const parts = [...shot.parts];
    if (!shot.alone && place.back !== undefined) this.neighbours(scene.around ?? [], place.back, parts, props, next !== 'tower' && next !== 'dungeon');
    for (const one of this.wardrobe.values()) { one.visible = false; if (one.horse) one.horse.visible = false; }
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
  private neighbours(around: Near[], back: number, parts: Part[], props: Prop[], horses: boolean): void {
    const taken = parts.flatMap((part) => [part.at, ...part.steps.flatMap(({ to }) => (to ? [to] : []))]).filter(([x]) => Math.abs(x) < 4);
    for (const { person, ahead, right, dead } of around) {
      const rides = horses && !dead && person.role === 'knight';
      let [x, z] = [ahead * 2.7 + right * 0.55 + (ahead ? 0 : 0.8), Math.max(back, -1.7 - Math.abs(right) * 1.5 - (rides ? 0.4 : 0))];
      for (let tries = 0; tries < 8 && taken.some(([a, b]) => Math.hypot(a - x, b - z) < (rides ? 1.9 : 1.15)); tries++) x += (x < 0 ? -1 : 1) * 0.75;
      taken.push([x, z]);
      if (dead) props.push({ what: 'grave', black: !person.yours, at: [x, z] });
      else parts.push({ person, at: [x, z], face: Math.atan2(person.yours ? 1 : -1, 0.55), stance: person.role === 'king' ? 'still' : 'stand', steps: [], ...(rides && { rides: 'right' as const }) });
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
      if (!thing.parent) { thing.traverse((one) => one.layers.enable(LAMPLIT)); this.world.add(thing); }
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
    this.shadowsOf(place);
    this.shine(place);
    return place;
  }
  /** The lamp draws whatever throws its shadow six times over. A thousand blades of grass aren't worth that. */
  private shadowsOf(place: Place): void {
    place.all.traverse((one) => {
      if (one instanceof Mesh && !(one instanceof InstancedMesh && one.count > 1)) one.layers.enable(LAMPLIT);
    });
  }
  private putLantern(place: Place): void {
    const [x, z] = place.lantern;
    this.lantern.position.set(x, place === this.places.get('gate') ? groundHeight(x, z) : place.floor(x, z), z);
  }
  private shine({ mood }: Place): void {
    setLight(mood);
    const { sun, around, lantern } = this;
    const { reach } = MOODS[mood];
    this.sunColor.value.copy(light.sun.value).multiplyScalar(light.sunPower.value);
    // What is behind the people is worth more than what is behind the camera.
    sun.target.position.set(0, 0, -reach / 3);
    sun.position.copy(light.sunFrom.value).multiplyScalar(reach * 2).add(sun.target.position);
    Object.assign(sun.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: 1, far: reach * 4 });
    sun.shadow.camera.updateProjectionMatrix();
    around.color.copy(light.fromSky.value);
    around.groundColor.copy(light.fromGround.value);
    around.intensity = light.skyPower.value * 2;
    lantern.visible = light.lantern.value > 0;
  }
  /** Waits for the sky of a place, but not for ever. */
  private async air({ mood }: Place): Promise<void> {
    const { sky } = MOODS[mood] as { sky?: Parameters<typeof loadSky>[0] };
    if (!sky) return;
    await Promise.race([loadSky(sky).then((found) => { if (this.place?.mood === mood) hang(found); }, () => {}), pause(8000)]);
  }
  private dress(role: Role, yours: boolean, nth: number): Soldier {
    const key = `${role} ${yours} ${nth}`;
    let one = this.wardrobe.get(key);
    if (!one) {
      one = new Soldier(this.people, { role, black: !yours, nth });
      one.visible = false;
      one.traverse((part) => part.layers.enable(LAMPLIT));
      this.wardrobe.set(key, one);
      this.world.add(one);
      const { horse } = one;
      if (horse) {
        horse.visible = false;
        horse.traverse((part) => part.layers.enable(LAMPLIT));
        this.world.add(horse);
      }
    }
    return one;
  }

  private fit(): void {
    const { clientWidth: w, clientHeight: h } = this.canvas;
    if (!w || !h) return;
    const full = Math.min(devicePixelRatio, Math.sqrt(POINTS / (w * h)));
    this.renderer.setPixelRatio(full * this.fineness);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.changed = true;
  }
  private changed = true;

  private readonly eye = new Vector3();
  private readonly target = new Vector3();
  /** Where the camera is in one of the shots, `much` of the way through it. */
  private view([, a, b, long]: Cut, much: number): { from: Vector3; at: Vector3; fov: number } {
    const p = Math.min(1, Math.max(0, much));
    const share = long ? p * p * p * (p * (p * 6 - 15) + 10) : much;
    return { from: new Vector3(...a.from).lerp(new Vector3(...b.from), share), at: new Vector3(...a.at).lerp(new Vector3(...b.at), share), fov: a.fov + (b.fov - a.fov) * share };
  }
  /** One shot can glide into the next if they are near each other, and if nothing has to be hidden by a cut. */
  private glides({ cuts, parts }: Shot, i: number): boolean {
    const [before, next] = [cuts[i - 1], cuts[i]!];
    if (!before) return false;
    const [a, b] = [this.view(before, 1), this.view(next, 0)];
    const turned = a.at.clone().sub(a.from).angleTo(b.at.clone().sub(b.from));
    return a.from.distanceTo(b.from) < 4.4 && turned < 1.15
      && !parts.some(({ steps, since, until }) => [since, until, ...steps.flatMap((step) => (step.jump || step.carry ? [step.from] : []))].some((when) => when !== undefined && Math.abs(when - next[0]) < 0.6));
  }
  private aim(shot: Shot, at: number): void {
    const { camera, eye, target } = this;
    const { cuts } = shot;
    const now = Math.max(0, cuts.findLastIndex(([since]) => at >= since));
    const through = (i: number, when: number) => {
      const [since] = cuts[i]!;
      const last = i === cuts.length - 1;
      // A long way goes with somebody who runs, however long the words are.
      const until = !last ? cuts[i + 1]![0] : cuts[i]![3] ? shot.length : this.lasts + 1.2;
      const p = (when - since) / Math.max(0.1, until - since);
      return last && !cuts[i]![3] ? 1 - (1 - Math.min(1, p)) ** 1.6 : p;
    };
    const view = this.view(cuts[now]!, Math.min(1, through(now, at)));
    const since = at - cuts[now]![0];
    if (since < GLIDE && this.glides(shot, now)) {
      // The last shot goes on moving while the next one takes over, so the camera never stops or jerks.
      const left = this.view(cuts[now - 1]!, through(now - 1, at));
      const p = since / GLIDE;
      const share = p * p * p * (p * (p * 6 - 15) + 10);
      view.from.lerpVectors(left.from, view.from, share);
      view.at.lerpVectors(left.at, view.at, share);
      view.fov = left.fov + (view.fov - left.fov) * share;
    }
    target.copy(view.at);
    eye.copy(view.from);
    // A narrow window steps back, so that nobody is cut off.
    const wide = Math.max(1, 1.55 / camera.aspect);
    camera.position.copy(eye).sub(target).multiplyScalar(wide).add(target);
    camera.lookAt(target);
    const { fov } = view;
    if (camera.fov !== fov) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
  }

  private start: number | undefined;
  private slow = 0;
  private counted = { since: 0, frames: 0, late: 0 };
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
    if (settled && step === beat.value && !first && !this.changed) { this.counted = { since: now, frames: 0, late: 0 }; this.before = undefined; return; }
    // While a scene plays everybody moves in every picture, as smoothly as the camera does. Only a scene that is holding keeps to the beats.
    const moment = settled ? step : world;
    beat.value = moment;
    this.sun.shadow.needsUpdate = true;
    for (const actor of this.actors) actor.play(at, moment);
    this.moveThings(at);
    if (this.bearer) {
      this.bearer.hand(this.lantern.position);
      this.lantern.position.y -= 0.53;
    }
    // Its shadows move with whoever throws them. Once the scene is holding they keep to the beats, like everything else.
    this.lantern.swing(moment, true);
    this.changed = false;
    this.aim(shot, at);
    this.canvas.classList.toggle('dim', shot.dip !== undefined && Math.abs(at - shot.dip) < 0.22);
    this.filter.render();
    this.drawn++;
    if (first) {
      // The first picture can take a moment, so the clock starts after it.
      this.began = performance.now() - this.skipped * 1000;
      this.canvas.classList.remove('dark');
      this.seen();
      this.counted = { since: performance.now(), frames: 0, late: 0 };
      this.before = undefined;
      return;
    }
    this.pace(now);
  }
  /**
   * Even is worth more than sharp. A picture that comes late can be seen as a jerk, so if more than a few do, everything is drawn a little
   * coarser, from the next cut on: changing it takes a moment too.
   */
  private pace(now: number): void {
    const { counted, options: { heldAt } } = this;
    const took = now - (this.before ?? now);
    this.before = now;
    counted.frames++;
    // How long one picture should take on this screen: the quickest there have been.
    if (took > 5) this.tick = Math.min(this.tick, took * 0.02 + this.tick * 0.98, 17);
    if (took > this.tick * 1.45) counted.late++;
    if (now - counted.since < 1000) return;
    this.framesPerSecond = Math.round((counted.frames * 1000) / (now - counted.since));
    const uneven = counted.late / counted.frames;
    this.counted = { since: now, frames: 0, late: 0 };
    if (heldAt !== undefined || this.settled) return;
    this.slow = uneven > 0.15 ? this.slow + 2 : uneven > 0.05 ? this.slow + 1 : Math.max(0, this.slow - 0.25);
    this.quick = uneven < 0.01 ? this.quick + 1 : 0;
    if (this.slow >= 2 && this.wanted === this.fineness && this.fineness > COARSEST) {
      // What was too much once isn't tried again for a while.
      this.patience = Math.min(240, this.patience * 2);
      // Far too slow, and there is no use in going down one step at a time.
      this.want(this.fineness * (uneven > 0.4 ? STEP * STEP : STEP));
      // One jerk now is better than one every moment until the next cut.
      if (uneven > 0.15) this.sharpen();
    } else if (this.quick >= this.patience && this.fineness < FULL) this.want(this.fineness / STEP);
  }
  private before: number | undefined;
  private tick = 17;
  private wanted = 1;
  private quick = 0;
  private patience = 20;
  private want(to: number): void {
    this.wanted = Math.min(FULL, Math.max(COARSEST, to));
    this.slow = this.quick = 0;
    try { localStorage.setItem(SHARPNESS, String(this.wanted)); } catch { /* Then it is found out again next time. */ }
  }
  /** Hidden by a cut. */
  private sharpen(): void {
    if (this.wanted === this.fineness) return;
    this.fineness = this.wanted;
    this.fit();
  }
}
