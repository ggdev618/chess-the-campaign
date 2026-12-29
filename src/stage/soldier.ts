// A foot soldier of Arden, built from hoops: a stand-in to judge the light and the filter with.
// The pose is a set of joint positions, worked out afresh on each beat.
import {
  BufferGeometry, CapsuleGeometry, CylinderGeometry, Euler, Float32BufferAttribute, Group, Matrix4, Mesh, Object3D, Quaternion,
  SphereGeometry, TorusGeometry, Vector3, type Material,
} from 'three/webgpu';
import { attribute, faceDirection, float, max, mix, mx_fractal_noise_float, positionLocal, sin, smoothstep, transformNormalToView, uniform, uv, vec2, vec3, vec4 } from 'three/tsl';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Role } from 'chessops/types';
import { beat } from './light.ts';
import { clothesOf, CLOSED, helmet, shield, weapon, type Wardrobe } from './gear.ts';
import { cloth, drape, mail, steel } from './material.ts';
import { loft, near, type LoftOptions, type Ring } from './shape.ts';
import type { Item } from '../story/scene.ts';
import { bow, keepsake, ribbon } from './props.ts';
import type { Stance } from './stance.ts';

const ring = (y: number, wide: number, deep = wide, z = 0, x = 0): Ring => ({ y, wide, deep, z, x });
const wave = Math.sin;

const PURPLE: [number, number, number] = [0.2, 0.015, 0.1];
export type Carried = 'own' | 'bow' | 'free' | 'nothing';
/** Cloth already draped over the body. */
export interface Cloak { cloak: Int16Array; hood: Int16Array }
/** What a person in a scene wears. Kings, queens and bishops have the long cape. */
export interface Dress { role: Role; black: boolean; cape: Int16Array; hood: Int16Array }
export const CAPED: ReadonlySet<Role> = new Set(['king', 'queen', 'bishop']);
const SIZE: Record<Role, [wide: number, tall: number]> = { pawn: [0.95, 0.94], knight: [1, 1], bishop: [0.98, 1.01], rook: [1.12, 1.04], queen: [1, 1.02], king: [1.05, 1.07] };

export class Soldier extends Group {
  private readonly part = {
    hips: new Group(), chest: new Group(), head: new Group(), spear: new Group(),
    leftArm: new Group(), leftForearm: new Group(), leftHand: new Group(), leftShoulder: new Group(),
    rightArm: new Group(), rightForearm: new Group(), rightHand: new Group(), rightShoulder: new Group(),
    leftThigh: new Group(), leftShin: new Group(), leftFoot: new Group(),
    rightThigh: new Group(), rightShin: new Group(), rightFoot: new Group(),
  };
  private readonly cloak: Cloak | undefined;
  private readonly plate: ReturnType<typeof steel>;
  private readonly darkPlate: ReturnType<typeof steel>;
  private readonly rust = steel({ shine: 0.16, tint: [0.62, 0.5, 0.4] });
  private readonly padding: ReturnType<typeof cloth>;
  private readonly leather: ReturnType<typeof cloth>;
  private readonly wood: ReturnType<typeof cloth>;
  private readonly blue = cloth([0.03, 0.038, 0.115], { worn: 0.6, weave: 160 });
  private readonly void: ReturnType<typeof cloth>;
  /** Everything hangs from this, so that the whole person can fall over. */
  private readonly body = new Group();
  private readonly dress: Dress | undefined;
  private readonly clothes: Wardrobe | undefined;
  private readonly shieldHolder = new Group();
  private readonly cape = { chest: uniform(new Matrix4()), low: uniform(new Matrix4()), pushed: uniform(0) };

  /** With a cloak, it is the clean version: smooth steel, brown leather and one long plain cloak. */
  constructor(cloak?: Cloak, dress?: Dress) {
    super();
    this.dress = dress;
    const w = this.clothes = dress && clothesOf(dress.black);
    const cloaked = Boolean(cloak || dress);
    this.cloak = cloak;
    const dents = cloaked ? 0.3 : 1;
    this.padding = w?.padding ?? cloth([0.03, 0.032, 0.045], { worn: 0.5, weave: 90 });
    this.void = w?.void ?? cloth([0.002, 0.002, 0.004], { worn: 0 });
    this.leather = w?.leather ?? cloth(cloaked ? [0.2, 0.105, 0.06] : [0.036, 0.02, 0.012], { worn: 0.7 });
    // Pale ash by night, or the shaft is lost against the dark.
    this.wood = w?.wood ?? cloth(cloaked ? [0.46, 0.33, 0.24] : [0.07, 0.042, 0.022], { worn: 0.6 });
    this.plate = w?.plate ?? steel({ dents, shine: cloaked ? 1.4 : 1 });
    this.darkPlate = w?.dark ?? steel({ shine: 0.45, tint: [0.62, 0.64, 0.7], dents });
    this.add(this.body);
    this.body.add(...Object.values(this.part));
    if (!dress || CLOSED.has(dress.role)) this.buildHead();
    this.buildChest();
    this.buildHips();
    for (const side of ['left', 'right'] as const) {
      this.buildArm(side);
      this.buildLeg(side);
    }
    if (!dress || dress.role === 'pawn') this.buildSpear();
    if (dress && w) {
      const { role } = dress;
      helmet(role, this.part.head, w, this.put);
      if (role !== 'pawn') weapon(role, this.part.spear, w, this.put);
      if (role === 'knight' || role === 'rook') {
        this.body.add(this.shieldHolder);
        shield(role, this.shieldHolder, w, this.put);
      }
      this.scale.set(SIZE[role][0], SIZE[role][1], SIZE[role][0]);
      for (const group of [...Object.values(this.part), this.shieldHolder]) join(group);
      this.own = [...this.part.spear.children];
    }
    this.traverse((o) => {
      if (o instanceof Mesh) o.castShadow = o.receiveShadow = true;
    });
    this.pose(0);
  }

  private own: Object3D[] = [];
  private bow: Group | undefined;
  private tied = new Map<number, Group>();
  /** What is in their hands: their own weapon, a bow, or their weapon and a free left hand. */
  carry(what: Carried): void {
    if (what === 'bow' && !this.bow) {
      this.bow = bow(this.dress!.black);
      this.bow.traverse((o) => { if (o instanceof Mesh) o.castShadow = o.receiveShadow = true; });
      this.part.spear.add(this.bow);
    }
    if (this.bow) this.bow.visible = what === 'bow';
    for (const one of this.own) one.visible = what !== 'bow' && what !== 'nothing';
    this.shieldHolder.visible = what === 'own';
  }
  private held = new Map<Item, Group>();
  hold(item: Item | undefined): void {
    if (item && !this.held.has(item)) {
      const thing = keepsake(item);
      // On the palm of a hand that points across the chest.
      thing.position.set(item === 'helmet' ? -0.1 : -0.045, item === 'helmet' ? -0.12 : -0.085, 0.0);
      thing.rotation.set(0, 0, Math.PI / 2);
      this.part.leftHand.add(thing);
      this.held.set(item, thing);
    }
    for (const [one, thing] of this.held) thing.visible = one === item;
  }
  /** Ties a ribbon round both arms, or takes it off. */
  wear(kind: number | undefined): void {
    for (const one of this.tied.values()) one.visible = false;
    if (kind === undefined) return;
    let one = this.tied.get(kind);
    if (!one) {
      const [left, right] = [ribbon(kind, 1), ribbon(kind, -1)];
      this.part.leftArm.add(left);
      this.part.rightArm.add(right);
      one = left;
      this.tied.set(kind, left);
      this.tied.set(kind + 100, right);
    }
    one.visible = true;
    this.tied.get(kind + 100)!.visible = true;
  }
  /** Where the left hand is, in the world. */
  hand(to: Vector3): Vector3 {
    this.updateWorldMatrix(true, true);
    return to.set(0, -0.09, 0).applyMatrix4(this.part.leftHand.matrixWorld);
  }

  private put = (to: Object3D, shape: BufferGeometry, material: Material, x = 0, y = 0, z = 0): Mesh => {
    const mesh = new Mesh(shape, material);
    mesh.position.set(x, y, z);
    to.add(mesh);
    return mesh;
  };
  private skin(to: Object3D, material: Material, rings: Ring[], options?: LoftOptions): Mesh {
    return this.put(to, loft(rings, options), material);
  }

  /** Origin at the top of the neck. */
  private buildHead(): void {
    const { head } = this.part;
    const fluted = this.dress ? 0.0035 : 0;
    const crest = (turn: number) => fluted * Math.cos(turn * Math.PI * 36) + 0.011 * (near(turn, 0, 0.045) + near(turn, 0.5, 0.05));
    // The skull of the helmet, down to a rolled edge.
    this.skin(head, this.plate, [
      ring(0.262, 0.004, 0.004, 0.0), ring(0.258, 0.03, 0.036, 0.0), ring(0.238, 0.068, 0.08, 0.002), ring(0.205, 0.095, 0.113, 0.004),
      ring(0.165, 0.108, 0.128, 0.006), ring(0.128, 0.111, 0.131, 0.008), ring(0.12, 0.116, 0.137, 0.008), ring(0.112, 0.112, 0.132, 0.008),
    ], { around: this.dress ? 140 : 64, up: 40, push: (turn, along) => crest(turn) * smooth(along * 4) });
    // The back of the helmet carries on down over the neck, flaring out.
    this.skin(head, this.plate, [
      ring(0.13, 0.109, 0.129, 0.008), ring(0.07, 0.108, 0.13, 0.004), ring(0.02, 0.113, 0.143, -0.004), ring(-0.012, 0.126, 0.166, -0.012),
    ], { from: 0.21, to: 0.79, around: 40, up: 18 });
    // The visor: a separate plate below the eyes, coming to a keel in front.
    this.skin(head, this.plate, [
      ring(0.09, 0.117, 0.136, 0.012), ring(0.083, 0.119, 0.142, 0.012), ring(0.05, 0.116, 0.15, 0.012), ring(0.01, 0.103, 0.138, 0.01),
      ring(-0.028, 0.083, 0.11, 0.008), ring(-0.04, 0.08, 0.106, 0.008),
    ], { from: -0.27, to: 0.27, around: 56, up: 26, push: (turn) => 0.024 * near(turn, 0, 0.13) });
    // Breathing holes.
    for (const side of [-1, 1]) {
      for (let i = 0; i < 6; i++) {
        const hole = new SphereGeometry(0.0042, 8, 6);
        const turn = side * (0.055 + (i % 3) * 0.022) * Math.PI * 2;
        const y = 0.04 - Math.floor(i / 3) * 0.021;
        this.put(head, hole, this.void, Math.sin(turn) * 0.121, y, 0.013 + Math.cos(turn) * 0.158);
      }
      const pivot = new CylinderGeometry(0.015, 0.017, 0.014, 14).rotateZ(Math.PI / 2);
      this.put(head, pivot, this.darkPlate, side * 0.117, 0.092, 0.006);
    }
    // Nothing but dark behind the slit.
    this.skin(head, this.void, [ring(0.16, 0.095, 0.115, 0.004), ring(0.05, 0.1, 0.124, 0.006), ring(-0.03, 0.074, 0.09)], { around: 32 });
  }

  /** Origin between the shoulders, at the base of the neck. */
  private buildChest(): void {
    const { chest } = this.part;
    // Mail over the neck and shoulders.
    this.skin(chest, this.clothes?.mail ?? mail([46, 20]), [
      ring(0.14, 0.076, 0.084, 0.012), ring(0.09, 0.082, 0.09, 0.008), ring(0.045, 0.105, 0.1), ring(0.012, 0.15, 0.112, -0.004),
      ring(-0.03, 0.196, 0.128, -0.008), ring(-0.075, 0.215, 0.142, -0.006),
    ], { around: 56, up: 30, push: (turn, along) => 0.004 * wave(turn * 60) * along });
    this.skin(chest, this.padding, [
      ring(-0.02, 0.16, 0.1), ring(-0.12, 0.178, 0.122, 0.002), ring(-0.26, 0.17, 0.122, 0.004), ring(-0.4, 0.146, 0.108), ring(-0.52, 0.15, 0.112),
    ], { around: 48 });
    // Breastplate: full at the chest, nipped at the waist, with a keel and rolled edges.
    this.skin(chest, this.plate, [
      ring(-0.052, 0.118, 0.112, 0.01), ring(-0.058, 0.124, 0.12, 0.012), ring(-0.066, 0.12, 0.116, 0.012), ring(-0.1, 0.15, 0.134, 0.014),
      ring(-0.18, 0.184, 0.152, 0.018), ring(-0.27, 0.183, 0.154, 0.018), ring(-0.35, 0.163, 0.134, 0.012), ring(-0.405, 0.153, 0.12, 0.006),
      ring(-0.43, 0.16, 0.127, 0.004),
    ], { from: -0.27, to: 0.27, around: this.dress ? 150 : 56, up: 44, square: 2.25, push: (turn, along) => 0.013 * near(turn, 0, 0.05) * smooth(along * 3)
      // Ridges fanning up from the waist.
      + (this.dress ? 0.0042 * Math.cos(turn * Math.PI * 2 * 26) * smooth((along - 0.3) * 6) * smooth((1 - along) * 5) * smooth((0.23 - Math.abs(turn)) * 14) : 0) });
    this.skin(chest, this.plate, [
      ring(-0.05, 0.13, 0.108, -0.008), ring(-0.12, 0.17, 0.13, -0.01), ring(-0.22, 0.183, 0.138, -0.01), ring(-0.34, 0.166, 0.122, -0.006), ring(-0.43, 0.158, 0.118, -0.004),
    ], { from: 0.24, to: 0.76, around: 44, up: 30, push: (turn) => -0.012 * near(turn, 0.5, 0.06) });
    // A second plate laid over the belly.
    this.skin(chest, this.plate, [
      ring(-0.262, 0.012, 0.166, 0.02), ring(-0.29, 0.11, 0.166, 0.02), ring(-0.33, 0.172, 0.15, 0.016), ring(-0.4, 0.163, 0.132, 0.008), ring(-0.436, 0.167, 0.136, 0.006),
    ], { from: -0.24, to: 0.24, around: 44, up: 20, push: (turn) => 0.012 * near(turn, 0, 0.05) });
    // Straps over the shoulders and down the sides.
    for (const side of [-1, 1]) {
      this.strap(chest, [[side * 0.105, -0.075, 0.125], [side * 0.118, -0.012, 0.075], [side * 0.12, 0.004, 0], [side * 0.118, -0.03, -0.09], [side * 0.105, -0.09, -0.135]], 0.024);
      for (const y of [-0.2, -0.32]) this.strap(chest, [[side * 0.165, y, 0.085], [side * 0.194, y, 0.01], [side * 0.165, y, -0.075]], 0.017);
    }
    if (this.dress) this.finery(this.dress, this.clothes!);
    const hood = this.cloak?.hood ?? (this.dress && CAPED.has(this.dress.role) ? this.dress.hood : undefined);
    if (hood) {
      if (this.cloak) this.hang(this.cloak.cloak, 0.008);
      this.hang(hood, 0.002);
      // Where the hood bunches up round the neck.
      for (const [i, size] of [1, 1.16].entries()) {
        const y = 0.112 - i * 0.034;
        const bunch = loft([
          ring(y + 0.004, 0.09 * size, 0.092 * size, -0.004), ring(y + 0.03, 0.104 * size, 0.108 * size, -0.01), ring(y + 0.018, 0.128 * size, 0.13 * size, -0.014),
          ring(y - 0.018, 0.134 * size, 0.136 * size, -0.016), ring(y - 0.045, 0.118 * size, 0.12 * size, -0.012),
        ], { around: 120, up: 26, push: (turn, along) => 0.007 * wave(turn * 38 + 3 * wave(turn * 12) + i * 2 + along * 4), move: (p, turn) => { p.y -= near(turn, 0.5, 0.4) * (0.012 + i * 0.03) + 0.006 * wave(turn * 25 + i); } });
        const { count } = bunch.getAttribute('position');
        bunch.setAttribute('depth', new Float32BufferAttribute(Float32Array.from({ length: count }, (_, k) => 0.35 + 0.5 * Math.sin((Math.floor(k / 121) / 26) * Math.PI)), 1));
        this.put(chest, bunch, this.drapery()).userData.alone = true;
      }
      return;
    }
    if (this.dress) return;
    // A short, ragged blue mantle, pinned on the left.
    const mantle = tattered(this.blue, 0.9, 13);
    mantle.positionNode = blowing(0.022, 5);
    this.skin(chest, mantle, [
      ring(0.05, 0.116, 0.112, -0.004), ring(0.035, 0.135, 0.128, -0.006), ring(0.0, 0.18, 0.146, -0.014), ring(-0.06, 0.236, 0.17, -0.024),
      ring(-0.16, 0.262, 0.19, -0.034), ring(-0.28, 0.255, 0.196, -0.04), ring(-0.4, 0.262, 0.215, -0.05),
    ], { from: 0.17, to: 0.83, around: 110, up: 36, push: folds(15, 0.024, 3) });
    this.skin(chest, this.blue, [
      ring(0.082, 0.088, 0.096, 0.006), ring(0.094, 0.108, 0.114, 0.002), ring(0.07, 0.132, 0.134, 0), ring(0.036, 0.14, 0.136, -0.002), ring(0.03, 0.12, 0.12, 0),
    ], { around: 72, up: 22, push: (turn, along) => 0.009 * wave(along * 9 + turn * 13) + 0.006 * wave(turn * 41 + along * 5) });
    // The spade: most of Arden's foot soldiers were farmers.
    const spade = new Group();
    this.put(spade, new CylinderGeometry(0.013, 0.014, 0.66, 10), this.wood);
    this.put(spade, new CylinderGeometry(0.011, 0.011, 0.13, 10).rotateZ(Math.PI / 2), this.wood, 0, 0.33);
    this.put(spade, spadeBlade(), this.rust, 0, -0.32);
    // Blade up, over the left shoulder, where it can be seen from every side.
    spade.position.set(0.03, -0.12, -0.225);
    spade.rotation.set(-0.06, 0, Math.PI - 0.46);
    chest.add(spade);
    this.strap(chest, [[-0.13, -0.33, -0.165], [-0.03, -0.2, -0.245], [0.07, -0.05, -0.24], [0.13, 0.02, -0.14]], 0.014);
  }

  private drapery() { return drape(this.clothes?.color ?? PURPLE); }

  /** Brass edges, rivets, a high collar and, for some, a tabard. */
  private finery({ role, cape }: Dress, w: Wardrobe): void {
    const { chest, hips } = this.part;
    const band = (y: number, wide: number, deep: number, z: number, from = -0.27, to = 0.27, material: Material = w.trim) => this.skin(chest, material, [
      ring(y + 0.009, wide, deep, z), ring(y + 0.007, wide + 0.006, deep + 0.006, z), ring(y - 0.007, wide + 0.006, deep + 0.006, z), ring(y - 0.009, wide, deep, z),
    ], { from, to, around: 70, up: 10, square: 2.25 });
    band(-0.064, 0.124, 0.12, 0.012);
    band(-0.424, 0.16, 0.128, 0.004);
    this.skin(chest, this.plate, [ring(0.115, 0.084, 0.094, 0.01), ring(0.11, 0.09, 0.1, 0.01), ring(0.06, 0.094, 0.104, 0.008), ring(0.02, 0.125, 0.118, 0.004), ring(-0.03, 0.165, 0.13, 0.002), ring(-0.05, 0.15, 0.142, 0.004), ring(-0.053, 0.146, 0.138, 0.004)],
      { around: 90, up: 30, push: (turn) => 0.012 * near(turn, 0, 0.06) });
    this.skin(chest, w.trim, [ring(0.12, 0.084, 0.094, 0.01), ring(0.119, 0.092, 0.102, 0.01), ring(0.106, 0.093, 0.103, 0.01), ring(0.104, 0.088, 0.098, 0.01)], { around: 60, up: 10 });
    for (const side of [-1, 1]) {
      // A round plate over each armpit, and rivets down the side.
      const disc = this.put(chest, new CylinderGeometry(0.046, 0.05, 0.012, 28).rotateX(Math.PI / 2), this.plate, side * 0.158, -0.105, 0.135);
      disc.rotation.y = side * 0.5;
      this.put(chest, new SphereGeometry(0.014, 14, 10).scale(1, 1, 0.7), w.trim, side * 0.162, -0.105, 0.143);
      for (let i = 0; i < 6; i++) {
        const angle = side * 1.36;
        const y = -0.16 - i * 0.045;
        const reach = 0.185 - Math.max(0, i - 2) * 0.007;
        this.put(chest, new SphereGeometry(0.0055, 8, 6), w.trim, Math.sin(angle) * reach, y, 0.016 + Math.cos(angle) * reach * 0.8 + 0.01);
      }
    }
    if (role === 'knight' || role === 'bishop') {
      // Cloth in the army's colour over the armour, front and back.
      for (const turn of [0, 0.5]) {
        this.skin(chest, w.cloth, [ring(-0.07, 0.152, 0.148, 0.014), ring(-0.2, 0.202, 0.176, 0.012), ring(-0.33, 0.198, 0.18, 0.01), ring(-0.47, 0.205, 0.185, 0.004)], { from: turn - 0.12, to: turn + 0.12, around: 40, up: 20, push: (t, along) => 0.003 * wave(t * 90 + along * 5) });
        this.skin(hips, w.cloth, [ring(0.07, 0.2, 0.18, 0.004), ring(-0.05, 0.218, 0.196, 0.004), ring(-0.3, 0.242, 0.236, 0.01), ring(-0.62, 0.27, 0.268, 0.016)], { from: turn - 0.11, to: turn + 0.11, around: 60, up: 30, push: (t, along) => 0.012 * along * wave(t * 70 + turn * 9) });
        this.skin(hips, w.trim, [ring(-0.59, 0.272, 0.27, 0.016), ring(-0.62, 0.275, 0.273, 0.016)], { from: turn - 0.11, to: turn + 0.11, around: 60, up: 4, push: (t) => 0.012 * wave(t * 70 + turn * 9) });
      }
    }
    if (role === 'rook') {
      // Great round shoulders.
      for (const side of ['left', 'right'] as const) {
        this.skin(this.part[`${side}Shoulder`], this.plate, [ring(0.12, 0.01), ring(0.115, 0.055, 0.06), ring(0.07, 0.118, 0.13), ring(0, 0.15, 0.16), ring(-0.06, 0.152, 0.16), ring(-0.066, 0.146, 0.154)], { around: 60, up: 30, push: (turn) => 0.006 * near(turn, 0.25, 0.06) });
        this.skin(this.part[`${side}Shoulder`], w.trim, [ring(-0.052, 0.153, 0.161), ring(-0.054, 0.158, 0.166), ring(-0.068, 0.158, 0.166), ring(-0.07, 0.15, 0.158)], { around: 60, up: 10 });
      }
    }
    if (CAPED.has(role)) this.wearCape(cape);
  }

  /**
   * The long cape. Its top moves with the chest, and the rest hangs straight down from the shoulders
   * however the person bends. Where it meets the ground it lies on it.
   */
  private wearCape(saved: Int16Array): void {
    const cloth = this.drapery();
    const place = attribute<'vec3'>('position', 'vec3');
    const normal = attribute<'vec3'>('normal', 'vec3');
    const depth = attribute<'float'>('depth', 'float');
    const worn = uniform(DRAPED);
    const rest = worn.mul(vec4(place, 1));
    const low = smoothstep(0.86, 1.42, rest.y).oneMinus();
    const hung = mix(this.cape.chest.mul(vec4(place, 1)).xyz, this.cape.low.mul(rest).xyz, low);
    const out = mix(this.cape.chest.mul(vec4(normal, 0)).xyz, this.cape.low.mul(worn.mul(vec4(normal, 0))).xyz, low).normalize();
    const loose = smoothstep(1.3, 0.4, rest.y).mul(smoothstep(-0.1, 0.5, rest.y));
    const loosened = hung.add(vec3(sin(beat.mul(1.3).add(uv().x.mul(5))).mul(0.012), 0, sin(beat.mul(1.1).add(uv().x.mul(8))).mul(0.014)).mul(loose));
    // A leg stretched out behind carries the cape with it.
    const stirred = loosened.sub(vec3(0, 0, this.cape.pushed.mul(smoothstep(0.15, 1.15, rest.y).oneMinus())));
    const lies = depth.mul(0.035).add(0.012);
    const under = max(lies.sub(stirred.y), 0);
    cloth.positionNode = vec3(stirred.x.add(out.x.mul(under).mul(0.55)), max(stirred.y, lies), stirred.z.add(out.z.mul(under).mul(0.55)));
    cloth.normalNode = transformNormalToView(mix(out, vec3(0, 1, 0), smoothstep(0.02, 0.12, under).mul(0.8)).normalize()).mul(faceDirection);
    const mesh = new Mesh(woven(saved), cloth);
    mesh.frustumCulled = false;
    this.add(mesh);
  }

  /** A piece of cloth from tools/drape-cloak.ts, which worked out how it falls. */
  private hang(saved: Int16Array, stir: number): void {
    const cloak = woven(saved);
    // It stirs in the middle. The hem lies on the ground.
    const loose = sin(uv().y.mul(3.14)).pow(2);
    const cloth = this.drapery();
    cloth.positionNode = positionLocal.add(vec3(sin(beat.mul(1.3).add(uv().x.mul(5))).mul(stir), 0, sin(beat.mul(1.1).add(uv().x.mul(8))).mul(stir)).mul(loose));
    this.put(this.part.chest, cloak, cloth).userData.alone = true;
  }

  /** Origin at the middle of the hips. */
  private buildHips(): void {
    const { hips } = this.part;
    // Three hoops below the breastplate.
    for (let i = 0; i < 3; i++) {
      const y = 0.09 - i * 0.045;
      const out = i * 0.01;
      this.skin(hips, i === 2 ? this.darkPlate : this.plate, [
        ring(y + 0.012, 0.158 + out, 0.124 + out), ring(y - 0.028, 0.169 + out, 0.136 + out), ring(y - 0.05, 0.178 + out, 0.145 + out), ring(y - 0.056, 0.181 + out, 0.148 + out),
      ], { around: 60, up: 12, push: (turn) => 0.01 * near(turn, 0, 0.04) });
    }
    if (this.dress?.role === 'pawn') {
      this.skin(hips, this.clothes!.cloth, [ring(0.02, 0.172, 0.138), ring(-0.1, 0.212, 0.186), ring(-0.3, 0.25, 0.232, 0.008), ring(-0.46, 0.28, 0.262, 0.012)], { around: 160, up: 30, push: folds(11, 0.02, 2) });
    } else if (this.dress?.role === 'bishop') {
      this.skin(hips, this.padding, [ring(0.02, 0.17, 0.135), ring(-0.1, 0.2, 0.172), ring(-0.4, 0.232, 0.218, 0.008), ring(-0.82, 0.29, 0.29, 0.012)], { around: 170, up: 40, push: folds(10, 0.026, 4) });
    } else if (this.cloak || this.dress) {
      this.skin(hips, this.leather, [ring(0.02, 0.17, 0.135), ring(-0.1, 0.208, 0.18), ring(-0.3, 0.238, 0.222, 0.008), ring(-0.4, 0.25, 0.245, 0.012)], { around: 120, up: 24, push: folds(9, 0.016, 1) });
    } else this.buildCoat();
    this.buildBelts();
  }

  private buildCoat(): void {
    const { hips } = this.part;
    // The long white coat, split in front.
    const white = tattered(cloth([0.52, 0.53, 0.52], { worn: 0.4, weave: 230 }), 0.86, 9);
    const mud = smoothstep(0.35, 1, uv().y.add(mx_fractal_noise_float(positionLocal.mul(9), 3).mul(0.28)));
    white.colorNode = vec3(0.58, 0.58, 0.55).mul(mx_fractal_noise_float(positionLocal.mul(vec3(14, 4, 14)), 3).mul(0.3).add(0.92))
      .mul(vec3(1, 1, 1).sub(vec3(0.62, 0.72, 0.84).mul(mud)));
    white.maskNode = ragged(0.84, 11).and(uv().x.sub(0.5).abs().lessThan(float(0.5).sub(uv().y.pow(1.4).mul(0.035))));
    white.positionNode = blowing(0.05, 3);
    this.skin(hips, white, [
      ring(0.02, 0.17, 0.135), ring(-0.03, 0.188, 0.155), ring(-0.14, 0.205, 0.178), ring(-0.3, 0.222, 0.196, 0.004), ring(-0.46, 0.246, 0.214, 0.006), ring(-0.64, 0.276, 0.238, 0.006),
    ], { around: 180, up: 40, push: folds(17, 0.03, 1) });
  }

  private buildBelts(): void {
    const { hips } = this.part;
    // Two belts, one hanging loose, with a buckle, a pouch and a knife.
    const belt = (tilt: number, y: number, out: number) => {
      const mesh = this.skin(hips, this.leather, [
        ring(y + 0.02, 0.18 + out, 0.147 + out), ring(y + 0.018, 0.186 + out, 0.153 + out), ring(y - 0.018, 0.189 + out, 0.156 + out), ring(y - 0.02, 0.182 + out, 0.149 + out),
      ], { around: 60, up: 8 });
      mesh.rotation.set(0.02, 0, tilt);
    };
    belt(0.02, -0.022, 0.004);
    belt(0.13, -0.05, 0.02);
    this.put(hips, new TorusGeometry(0.021, 0.0055, 8, 20), this.plate, 0.012, -0.024, 0.168);
    this.put(hips, new SphereGeometry(0.052, 18, 14).scale(1, 1.15, 0.62), this.leather, -0.155, -0.085, 0.1).rotation.y = -0.9;
    const knife = new Group();
    this.put(knife, loft([ring(0, 0.017, 0.012), ring(-0.2, 0.014, 0.009), ring(-0.27, 0.004, 0.003)], { around: 14, capped: true }), this.leather);
    this.put(knife, new CylinderGeometry(0.009, 0.011, 0.1, 10), this.wood, 0, 0.062);
    this.put(knife, new CapsuleGeometry(0.0085, 0.06, 4, 8).rotateZ(Math.PI / 2), this.plate, 0, 0.008);
    this.put(knife, new SphereGeometry(0.016, 12, 10), this.plate, 0, 0.12);
    knife.position.set(0.2, -0.08, 0.06);
    knife.rotation.set(0.5, 0.2, 0.18);
    hips.add(knife);
  }

  private buildArm(side: 'left' | 'right'): void {
    const out = side === 'left' ? 1 : -1;
    const [arm, forearm, hand, shoulder] = [this.part[`${side}Arm`], this.part[`${side}Forearm`], this.part[`${side}Hand`], this.part[`${side}Shoulder`]];
    this.skin(arm, mail([26, 26]), [ring(0.04, 0.05), ring(0, 0.064), ring(-0.09, 0.062), ring(-0.2, 0.053), ring(-0.31, 0.05)], { around: 30, up: 26 });
    this.skin(arm, this.plate, [ring(-0.125, 0.064, 0.066), ring(-0.13, 0.067, 0.069), ring(-0.2, 0.061, 0.063), ring(-0.25, 0.058, 0.06), ring(-0.255, 0.061, 0.063)],
      { from: 0.25 - 0.3 * 1, to: 0.25 + 0.3, around: 34 }).rotation.y = out < 0 ? Math.PI : 0;
    // Shoulder: one big cap with two plates sliding out from under it.
    const lames: [number, number][] = [[0, 1], [1, 0.95], [2, 0.89]];
    for (const [i, size] of lames) {
      const y = -0.028 - i * 0.042;
      const mesh = this.skin(shoulder, this.plate, i === 0
        ? [ring(0.068, 0.006, 0.006), ring(0.064, 0.035, 0.04), ring(0.045, 0.072, 0.08), ring(0.005, 0.098, 0.106), ring(-0.045, 0.106, 0.112), ring(-0.05, 0.112, 0.118), ring(-0.056, 0.108, 0.114)]
        : [ring(y + 0.02, 0.097 * size, 0.105 * size), ring(y - 0.03, 0.101 * size, 0.108 * size), ring(y - 0.036, 0.106 * size, 0.113 * size), ring(y - 0.041, 0.102 * size, 0.109 * size)],
      { from: 0.25 - 0.34, to: 0.25 + 0.34, around: 44, up: i === 0 ? 30 : 12, push: (turn) => 0.006 * near(turn, 0.25, 0.05) });
      mesh.rotation.y = out < 0 ? Math.PI : 0;
    }
    // Elbow, forearm and the flared cuff of the glove.
    this.skin(forearm, this.plate, [ring(0.062, 0.05, 0.05), ring(0.055, 0.058, 0.06), ring(0.0, 0.066, 0.074), ring(-0.05, 0.058, 0.062), ring(-0.058, 0.052, 0.055)],
      { from: 0.13, to: 0.87, around: 40, push: (turn) => 0.02 * near(turn, 0.5, 0.09) });
    this.put(forearm, new SphereGeometry(0.061, 26, 20), this.plate);
    this.skin(forearm, this.padding, [ring(0.03, 0.046), ring(-0.1, 0.045), ring(-0.25, 0.034)], { around: 24 });
    this.skin(forearm, this.plate, [ring(-0.052, 0.054, 0.056), ring(-0.058, 0.058, 0.06), ring(-0.1, 0.056, 0.058), ring(-0.18, 0.046, 0.048), ring(-0.215, 0.042, 0.043)],
      { around: 36, push: (turn) => 0.004 * near(turn, 0.5, 0.05) });
    this.skin(forearm, this.darkPlate, [ring(-0.15, 0.062, 0.064), ring(-0.156, 0.065, 0.067), ring(-0.2, 0.052, 0.054), ring(-0.25, 0.04, 0.042)], { around: 34 });
    // The hand hangs down -y, palm toward the body, and curls round +z.
    this.skin(hand, this.leather, [ring(0.012, 0.03, 0.034), ring(-0.03, 0.026, 0.042), ring(-0.08, 0.023, 0.045), ring(-0.095, 0.016, 0.04)], { around: 22, square: 2.8, capped: true });
    this.skin(hand, this.plate, [ring(0.008, 0.036, 0.04), ring(-0.03, 0.032, 0.047), ring(-0.07, 0.03, 0.049), ring(-0.088, 0.024, 0.046)], { from: 0.08, to: 0.42, around: 20, square: 2.6 }).rotation.y = out < 0 ? Math.PI : 0;
    for (let finger = 0; finger < 4; finger++) {
      let at = new Vector3(0, -0.088 - (finger === 1 || finger === 2 ? 0.006 : 0), 0.033 - finger * 0.0215);
      let bend = side === 'right' ? 0.6 : 0.3;
      for (let bone = 0; bone < 3; bone++) {
        const long = [0.036, 0.028, 0.022][bone]!;
        const next = at.clone().add(new Vector3(-out * Math.sin(bend) * long, -Math.cos(bend) * long, 0));
        const mesh = this.put(hand, new CapsuleGeometry(0.0098 - bone * 0.0008, long, 4, 10), bone < 2 ? this.darkPlate : this.leather);
        mesh.position.copy(at).lerp(next, 0.5);
        mesh.quaternion.setFromUnitVectors(new Vector3(0, -1, 0), next.clone().sub(at).normalize());
        at = next;
        bend += side === 'right' ? 1.15 : 0.45;
      }
    }
    const thumb = this.put(hand, new CapsuleGeometry(0.0115, 0.05, 4, 10), this.leather, -out * 0.022, -0.05, 0.046);
    thumb.rotation.set(-0.5, 0, -out * 0.7);
  }

  private buildLeg(side: 'left' | 'right'): void {
    const [thigh, shin, foot] = [this.part[`${side}Thigh`], this.part[`${side}Shin`], this.part[`${side}Foot`]];
    this.skin(thigh, this.padding, [ring(0.06, 0.085), ring(-0.1, 0.09), ring(-0.3, 0.07), ring(-0.44, 0.06)], { around: 28 });
    this.skin(shin, this.plate, [ring(0.07, 0.056, 0.05), ring(0.06, 0.064, 0.066), ring(0, 0.07, 0.082, 0.006), ring(-0.055, 0.062, 0.066), ring(-0.065, 0.058, 0.06)],
      { from: -0.34, to: 0.34, around: 40, push: (turn) => 0.012 * near(turn, 0, 0.08) });
    this.skin(shin, this.padding, [ring(0.04, 0.055), ring(-0.15, 0.055, 0.06, -0.012), ring(-0.4, 0.036)], { around: 24 });
    this.skin(shin, this.plate, [ring(-0.06, 0.058, 0.062, -0.004), ring(-0.07, 0.062, 0.066, -0.004), ring(-0.16, 0.063, 0.07, -0.012), ring(-0.3, 0.046, 0.05, -0.002), ring(-0.39, 0.044, 0.05), ring(-0.41, 0.052, 0.058)],
      { around: 40, up: 34, push: (turn) => 0.009 * near(turn, 0, 0.05) });
    const shoe = loft([ring(0, 0.044, 0.05), ring(0.05, 0.05, 0.046), ring(0.12, 0.052, 0.036), ring(0.2, 0.038, 0.024), ring(0.25, 0.008, 0.01)], { around: 28, up: 26, push: (_, along) => 0.002 * wave(along * 60) });
    shoe.applyMatrix4(new Matrix4().makeRotationX(Math.PI / 2)).translate(0, -0.045, -0.05);
    this.put(foot, shoe, this.darkPlate);
    this.put(foot, new SphereGeometry(0.05, 18, 14).scale(0.95, 0.9, 1.05), this.leather, 0, -0.045, -0.035);
  }

  /** Origin where the hand holds it. */
  private buildSpear(): void {
    const { spear } = this.part;
    this.put(spear, new CylinderGeometry(0.0125, 0.0145, 2.25, 12), this.wood, 0, -0.08);
    this.put(spear, loft([ring(0, 0.018), ring(0.05, 0.016), ring(0.11, 0.013)], { around: 14 }), this.plate, 0, 1.0);
    // A leaf-shaped blade with a ridge down each face.
    const blade = loft([ring(0, 0.01, 0.009), ring(0.03, 0.02, 0.009), ring(0.08, 0.036, 0.008), ring(0.15, 0.028, 0.007), ring(0.24, 0.012, 0.005), ring(0.3, 0.0006, 0.0006)],
      { around: 24, up: 36, square: 1.05 });
    this.put(spear, blade, this.plate, 0, 1.1);
    for (const y of [0.98, 0.94, -0.03, -0.09]) this.put(spear, new TorusGeometry(0.0145, 0.003, 6, 14).rotateX(Math.PI / 2), this.leather, 0, y);
    if (this.cloak || this.dress) return;
    // A torn strip of blue, so you can see which way the wind blows.
    const flag = tattered(cloth([0.035, 0.05, 0.17], { worn: 0.6 }), 0.78, 6);
    const share = uv().y;
    flag.positionNode = positionLocal.add(vec3(
      share.mul(-0.03), share.mul(-0.12).add(sin(share.mul(6).sub(beat.mul(4.2))).mul(share).mul(0.018)), sin(share.mul(8).sub(beat.mul(5))).mul(share).mul(0.045),
    ));
    this.put(spear, strip(0.4, 0.13), flag, 0.012, 0.9);
  }

  private strap(to: Object3D, points: [number, number, number][], wide: number): void {
    const line = points.map((p) => new Vector3(...p));
    const positions: number[] = [];
    const index: number[] = [];
    line.forEach((p, i) => {
      const along = (line[i + 1] ?? p).clone().sub(line[i - 1] ?? p).normalize();
      const out = new Vector3(p.x, 0, p.z).normalize().add(new Vector3(0, Math.abs(along.y) < 0.7 ? 0.4 : 0, 0)).normalize();
      const across = along.cross(out).normalize().multiplyScalar(wide);
      positions.push(...p.clone().add(across).toArray(), ...p.clone().sub(across).toArray());
      if (i) index.push(i * 2 - 2, i * 2 - 1, i * 2, i * 2, i * 2 - 1, i * 2 + 1);
    });
    const shape = new BufferGeometry();
    shape.setAttribute('position', new Float32BufferAttribute(positions, 3));
    shape.setAttribute('uv', new Float32BufferAttribute(new Float32Array((positions.length / 3) * 2), 2));
    shape.setIndex(index);
    shape.computeVertexNormals();
    this.put(to, shape, this.leather);
  }

  /** Standing, leaning a little on the spear, looking down and now and then up. */
  pose(time: number): void {
    const p = this.part;
    const breath = Math.sin(time * 1.5);
    const sway = Math.sin(time * 0.42);
    // Mostly looking down at the grass. For a few seconds in every fourteen, looking up.
    const look = smooth(Math.sin(time * 0.45 - 1.2) * 2.2 - 1.1);

    const hips = new Vector3(0.022 + sway * 0.006, 0.93, 0);
    p.hips.position.copy(hips);
    p.hips.rotation.set(0.02, 0.1, -0.045);
    const chest = hips.clone().add(new Vector3(-0.012 - sway * 0.004, 0.505 + breath * 0.0035, 0.012));
    p.chest.position.copy(chest);
    p.chest.rotation.set(0.045 + breath * 0.008, -0.07 + sway * 0.012, 0.05);
    p.chest.updateMatrix();
    const inChest = (x: number, y: number, z: number) => new Vector3(x, y, z).applyMatrix4(p.chest.matrix);

    p.head.position.copy(inChest(0, 0.075, 0.012));
    p.head.rotation.set(0.5 - look * 0.5 + breath * 0.008, 0.24 - look * 0.5, 0.05 - look * 0.05);

    // The spear stands in the ground. The right hand holds it, and the left hangs.
    const butt = new Vector3(-0.4, 0, 0.21);
    const lean = new Vector3(0.045 + sway * 0.006, 1, -0.03).normalize();
    const grip = butt.clone().addScaledVector(lean, 1.17);
    p.spear.position.copy(grip);
    p.spear.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), lean);

    const right = inChest(-0.2, -0.045, 0);
    const wrist = grip.clone().add(new Vector3(0.062, -0.02, -0.075));
    const elbow = bendToward(right, wrist, 0.3, 0.27, new Vector3(-0.55, -0.75, -0.4));
    limb(p.rightArm, right, elbow, new Vector3(0, 0, 1));
    limb(p.rightForearm, elbow, wrist, new Vector3(0.5, 0.6, 0.2));
    limb(p.rightHand, wrist, grip.clone().add(new Vector3(0.014, 0.012, 0.012)), new Vector3(0, 1, 0));
    this.shoulder('right', right, elbow);

    const left = inChest(0.2, -0.045, 0);
    const leftElbow = left.clone().add(new Vector3(0.1, -0.285, -0.035 + breath * 0.002));
    const leftWrist = leftElbow.clone().add(new Vector3(0.0 + sway * 0.004, -0.245, 0.1));
    limb(p.leftArm, left, leftElbow, new Vector3(0, 0, 1));
    limb(p.leftForearm, leftElbow, leftWrist, new Vector3(0, 0, 1));
    limb(p.leftHand, leftWrist, leftWrist.clone().add(new Vector3(-0.012, -0.1, 0.03)), new Vector3(0.15, 0, 1));
    this.shoulder('left', left, leftElbow);

    // Weight on the left leg, the right knee loose.
    this.leg('left', hips.clone().add(new Vector3(0.095, -0.03, 0)), new Vector3(0.105, 0.095, -0.02), new Vector3(0.1, 0, 1), 0.2);
    this.leg('right', hips.clone().add(new Vector3(-0.095, -0.03, 0)), new Vector3(-0.17, 0.095, 0.12), new Vector3(-0.3, 0, 1), -0.42);
  }

  /**
   * Takes up any stance. `speed` is how fast the person is moving, in metres a second, and makes the cape trail behind.
   */
  take(stance: Stance, time: number, speed = 0): void {
    const p = this.part;
    const breath = Math.sin(time * 1.5);
    const [over, aside] = stance.tip.map((n) => Math.abs(Math.sin(n))) as [number, number];
    const tipped = Math.max(over, aside);
    const alive = 1 - tipped;
    this.body.rotation.set(stance.tip[0], 0, stance.tip[1]);
    this.body.position.set(0, 0.165 * over ** 1.6 + 0.22 * aside ** 1.6, 0);
    this.body.updateMatrix();

    const hips = new Vector3(...stance.hips);
    p.hips.position.copy(hips);
    p.hips.rotation.set(...stance.hipsTurn);
    p.chest.rotation.set(stance.chest[0] + breath * 0.01 * alive, stance.chest[1], stance.chest[2]);
    // The back bends a little, so the chest swings out less than a straight pole would.
    const spine = new Vector3(0, 0.505 + breath * 0.0035 * alive, 0).applyAxisAngle(new Vector3(1, 0, 0), stance.chest[0] * 0.8);
    p.chest.position.copy(hips).add(spine).add(new Vector3(-0.012, 0, 0.012));
    p.chest.updateMatrix();
    const inChest = (x: number, y: number, z: number) => new Vector3(x, y, z).applyMatrix4(p.chest.matrix);
    p.head.position.copy(inChest(0, 0.075, 0.012));
    p.head.rotation.set(stance.head[0] + stance.chest[0] * 0.6 + breath * 0.008 * alive, stance.head[1] + stance.chest[1], stance.head[2] + stance.chest[2] * 0.5);

    const free = stance.dropped[0];
    const aim = new Vector3(...stance.aim).normalize();
    const grip = new Vector3(...stance.grip);
    p.spear.position.copy(grip);
    p.spear.quaternion.setFromUnitVectors(UP, aim);
    if (free > 0) {
      // Once it is on the ground it doesn't move with the body any more.
      const back = this.body.matrix.clone().invert();
      p.spear.position.lerp(new Vector3(...RESTS.at).applyMatrix4(back), free);
      p.spear.quaternion.slerp(new Quaternion().setFromRotationMatrix(back).multiply(new Quaternion().setFromUnitVectors(UP, RESTS.aim)), free);
    }

    // Each hand closes round the weapon, or hangs free.
    const hold = (side: 'left' | 'right', along: number, on: number, wristFree: Vector3, wayFree: Vector3) => {
      const out = side === 'left' ? 1 : -1;
      const joint = inChest(out * 0.2, -0.045, 0);
      const held = grip.clone().addScaledVector(aim, along);
      const way = held.clone().sub(joint);
      way.addScaledVector(aim, -way.dot(aim)).normalize();
      const palm = new Vector3().crossVectors(way, aim).multiplyScalar(-out);
      const wrist = held.clone().addScaledVector(way, -0.082).addScaledVector(palm, -0.016).lerp(wristFree, 1 - on);
      way.lerp(wayFree, 1 - on).normalize();
      const line = wrist.clone().sub(joint);
      if (line.length() > 0.565) wrist.copy(joint).addScaledVector(line.normalize(), 0.565);
      const elbow = bendToward(joint, wrist, 0.3, 0.27, new Vector3(out * 0.55, -0.75, -0.4));
      limb(p[`${side}Arm`], joint, elbow, AHEAD);
      limb(p[`${side}Forearm`], elbow, wrist, Math.abs(wrist.clone().sub(elbow).normalize().z) > 0.9 ? UP : AHEAD);
      limb(p[`${side}Hand`], wrist, wrist.clone().add(way), aim.clone().multiplyScalar(on).add(new Vector3(out * 0.15, 0.3, 1).multiplyScalar(1 - on)));
      this.shoulder(side, joint, elbow);
      return wrist;
    };
    const left = new Vector3(...stance.left);
    const leftWay = new Vector3(...stance.leftAim).normalize();
    hold('right', 0, 1 - free, new Vector3(...stance.right), new Vector3(-leftWay.x, leftWay.y, leftWay.z));
    const wrist = hold('left', stance.both[1], stance.both[0] * (1 - free), left, leftWay);
    this.shieldHolder.rotation.set(-stance.shield[1], stance.shield[0], 0, 'YXZ');
    this.shieldHolder.position.copy(wrist).add(new Vector3(0, 0, 0.035).applyEuler(this.shieldHolder.rotation));

    for (const [side, out, k] of [['left', 1, 0], ['right', -1, 1]] as const) {
      const ankle = new Vector3(stance.feet[k * 3]!, stance.feet[k * 3 + 1]!, stance.feet[k * 3 + 2]!);
      const turn = stance.toes[k]!;
      const hip = new Vector3(out * 0.095, -0.03, 0).applyEuler(p.hips.rotation).add(hips);
      this.leg(side, hip, ankle, new Vector3(Math.sin(turn) * 0.6, 0, 1), turn);
      // On tiptoe behind, flat on the ground in front.
      p[`${side}Foot`].rotation.x = ankle.y < 0 ? Math.min(1.3, -ankle.y * 4) : tipped > 0.3 ? 0.35 * tipped : Math.max(0, ankle.y - 0.1) * 5;
    }

    if (!this.dress || !CAPED.has(this.dress.role)) return;
    this.cape.pushed.value = tipped > 0.5 ? 0 : Math.max(0, -Math.min(stance.feet[2], stance.feet[5]) - 0.06);
    const chest = this.cape.chest.value.multiplyMatrices(this.body.matrix, p.chest.matrix);
    const from = new Vector3(0.01, 1.4, 0);
    const now = from.clone().applyMatrix4(UNDRAPE).applyMatrix4(chest);
    const swing = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), Math.min(0.5, speed * 0.13) + stance.chest[0] * 0.12);
    const turn = new Quaternion().setFromAxisAngle(UP, stance.chest[1] * 0.45);
    const lying = new Quaternion().slerp(this.body.quaternion, tipped).multiply(turn).multiply(swing);
    this.cape.low.value.compose(now, lying, new Vector3(1, 1, 1)).multiply(new Matrix4().makeTranslation(-from.x, -from.y, -from.z));
  }

  private shoulder(side: 'left' | 'right', joint: Vector3, elbow: Vector3): void {
    const group = this.part[`${side}Shoulder`];
    limb(group, joint, elbow, new Vector3(0, 0, 1));
    // The plates follow the arm only part of the way.
    group.quaternion.slerp(this.part.chest.quaternion, 0.45);
  }
  private leg(side: 'left' | 'right', hip: Vector3, ankle: Vector3, forward: Vector3, turn: number): void {
    const knee = bendToward(hip, ankle, 0.43, 0.41, forward);
    limb(this.part[`${side}Thigh`], hip, knee, forward);
    limb(this.part[`${side}Shin`], knee, ankle, forward);
    this.part[`${side}Foot`].position.copy(ankle);
    this.part[`${side}Foot`].rotation.set(0, turn, 0);
  }
}

const UP = new Vector3(0, 1, 0);
const AHEAD = new Vector3(0, 0, 1);
/** Where a weapon that has been dropped comes to lie. */
const RESTS = { at: [-0.62, 0.03, 0.2] as const, aim: new Vector3(-0.5, 0, 0.86) };
/** Where the chest was when tools/drape-cloak.ts let the cloth settle, and the way back from there. */
const DRAPED = new Matrix4().compose(new Vector3(0.01, 1.435, 0.012), new Quaternion().setFromEuler(new Euler(0.045, -0.07, 0.05)), new Vector3(1, 1, 1));
const UNDRAPE = DRAPED.clone().invert();

function woven(saved: Int16Array): BufferGeometry {
  const [across, down] = [saved[0]!, saved[1]!];
  const count = (across + 1) * (down + 1);
  const [positions, uvs, depth] = [new Float32Array(count * 3), new Float32Array(count * 2), new Float32Array(count)];
  const index: number[] = [];
  for (let k = 0; k < count; k++) {
    const [i, j] = [k % (across + 1), Math.floor(k / (across + 1))];
    for (let c = 0; c < 3; c++) positions[k * 3 + c] = saved[2 + k * 4 + c]! / 10_000;
    depth[k] = saved[2 + k * 4 + 3]! / 10_000;
    uvs.set([i / across, j / down], k * 2);
    if (i < across && j < down) index.push(k, k + across + 1, k + 1, k + 1, k + across + 1, k + across + 2);
  }
  const shape = new BufferGeometry();
  shape.setAttribute('position', new Float32BufferAttribute(positions, 3));
  shape.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
  shape.setAttribute('depth', new Float32BufferAttribute(depth, 1));
  shape.setIndex(index);
  shape.computeVertexNormals();
  return shape;
}

/** Joins everything of one material into one shape, because the computer draws one big thing far faster than fifty small ones. */
function join(group: Group): void {
  const piles = new Map<Material, BufferGeometry[]>();
  const gather = (from: Object3D) => {
    for (const child of [...from.children]) {
      gather(child);
      if (!(child instanceof Mesh) || child.userData.alone) continue;
      child.updateMatrix();
      const matrix = child.matrix.clone();
      for (let up = child.parent!; up !== group; up = up.parent!) { up.updateMatrix(); matrix.premultiply(up.matrix); }
      const shape = (child.geometry as BufferGeometry).clone().applyMatrix4(matrix);
      for (const name of Object.keys(shape.attributes)) if (!['position', 'normal', 'uv'].includes(name)) shape.deleteAttribute(name);
      if (!shape.index) shape.setIndex([...Array(shape.getAttribute('position').count).keys()]);
      const pile = piles.get(child.material as Material) ?? [];
      pile.push(shape);
      piles.set(child.material as Material, pile);
      child.removeFromParent();
    }
  };
  gather(group);
  for (const [material, shapes] of piles) group.add(new Mesh(mergeGeometries(shapes)!, material));
}

const smooth = (x: number) => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
};

/** Places a part that was built hanging down -y, with its front toward +z. */
const [axisX, axisY, axisZ, basis] = [new Vector3(), new Vector3(), new Vector3(), new Matrix4()];
function limb(part: Group, from: Vector3, to: Vector3, front: Vector3): void {
  axisY.copy(from).sub(to).normalize();
  axisX.crossVectors(axisY, front).normalize();
  axisZ.crossVectors(axisX, axisY);
  part.position.copy(from);
  part.quaternion.copy(new Quaternion().setFromRotationMatrix(basis.makeBasis(axisX, axisY, axisZ)));
}

/** Where the elbow or knee goes, given both ends, the two lengths and which way it points. */
function bendToward(from: Vector3, to: Vector3, first: number, second: number, pole: Vector3): Vector3 {
  const line = to.clone().sub(from);
  const long = Math.min(line.length(), (first + second) * 0.999);
  line.normalize();
  const along = (first * first - second * second + long * long) / (2 * long);
  const out = Math.sqrt(Math.max(0, first * first - along * along));
  const side = pole.clone().addScaledVector(line, -pole.dot(line)).normalize();
  return from.clone().addScaledVector(line, along).addScaledVector(side, out);
}

/** Cloth hanging in folds that deepen toward the hem. */
const folds = (count: number, deep: number, seed: number) => (turn: number, along: number) => {
  const a = turn * Math.PI * 2;
  const main = wave(a * count + 1.7 * wave(a * 3 + seed) + seed) * 0.62 + wave(a * (count * 0.5) + seed * 2 + along * 1.5) * 0.4;
  return deep * main * smooth(along * 1.15) + deep * 0.3 * wave(a * count * 2.3 + along * 4) * along;
};

/** Holes and torn threads below `from`, where 1 is the hem. */
function ragged(from: number, count: number) {
  const tear = mx_fractal_noise_float(vec2(uv().x.mul(count * 4), uv().y.mul(3)), 3).mul(0.5).add(0.5);
  return uv().y.lessThan(float(from).add(tear.mul(1.25 * (1 - from) + 0.02)));
}
function tattered<M extends ReturnType<typeof cloth>>(material: M, from: number, count: number): M {
  material.maskNode = ragged(from, count);
  return material;
}
/** Moves the loose end of a cloth in the wind. */
function blowing(far: number, waves: number) {
  const loose = uv().y.pow(1.7);
  const roll = sin(uv().x.mul(waves * 6.283).add(uv().y.mul(3)).sub(beat.mul(2.1)));
  const gust = sin(beat.mul(0.9)).mul(0.5).add(0.9);
  return positionLocal.add(vec3(roll.mul(0.5).add(gust), 0, roll.mul(0.6).add(0.1)).mul(loose).mul(far));
}

function strip(long: number, wide: number): BufferGeometry {
  const steps = 26;
  const positions: number[] = [];
  const uvs: number[] = [];
  const index: number[] = [];
  for (let i = 0; i <= steps; i++) {
    const share = i / steps;
    for (const j of [0, 1]) {
      positions.push(share * long, (j - 0.5) * wide * (1 - share * 0.55), 0);
      uvs.push(j, share);
    }
    if (i < steps) index.push(i * 2, i * 2 + 2, i * 2 + 1, i * 2 + 1, i * 2 + 2, i * 2 + 3);
  }
  const shape = new BufferGeometry();
  shape.setAttribute('position', new Float32BufferAttribute(positions, 3));
  shape.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
  shape.setIndex(index);
  shape.computeVertexNormals();
  return shape;
}
function spadeBlade(): BufferGeometry {
  return loft([ring(0.03, 0.016, 0.014), ring(0, 0.03, 0.012), ring(-0.015, 0.078, 0.007), ring(-0.13, 0.08, 0.005), ring(-0.19, 0.06, 0.005), ring(-0.225, 0.004, 0.003)], { around: 28, up: 30, square: 3 });
}
