// One person on their feet: the joints, what they hold, and how both move. What they look like is in person.ts.
import { BufferGeometry, Group, Matrix4, Mesh, Object3D, Quaternion, Vector3, type Material } from 'three/webgpu';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Role } from 'chessops/types';
import { clothesOf, shield, weapon } from './gear.ts';
import { Horse } from './horse.ts';
import type { Item } from '../story/scene.ts';
import { dressed, restOf, type Air, type People } from './person.ts';
import { bow, keepsake, ribbon } from './props.ts';
import type { Stance } from './stance.ts';

export type Carried = 'own' | 'bow' | 'free' | 'nothing';
/** Who somebody in a scene is. `nth` tells people of one kind apart. */
export interface Dress { role: Role; black: boolean; nth: number }
const SIZE: Record<Role, [wide: number, tall: number]> = { pawn: [0.95, 0.94], knight: [1, 1], bishop: [0.98, 1.01], rook: [1.12, 1.04], queen: [1, 1.02], king: [1.05, 1.07] };

export class Soldier extends Group {
  private readonly part = {
    hips: new Group(), chest: new Group(), head: new Group(), spear: new Group(),
    leftArm: new Group(), leftForearm: new Group(), leftHand: new Group(), leftShoulder: new Group(),
    rightArm: new Group(), rightForearm: new Group(), rightHand: new Group(), rightShoulder: new Group(),
    leftThigh: new Group(), leftShin: new Group(), leftFoot: new Group(),
    rightThigh: new Group(), rightShin: new Group(), rightFoot: new Group(),
  };
  /** Everything hangs from this, so that the whole person can fall over. */
  private readonly body = new Group();
  /** What hangs from the shoulders, straight down however they bend. */
  private readonly mantle = new Group();
  private readonly dress: Dress;
  private readonly shieldHolder = new Group();
  /** A knight has one. It is a thing of its own in the world, because its rider can lose it. */
  readonly horse: Horse | undefined;
  private readonly air: Air = { flow: 0, aside: 0, pushed: 0, up: 1, legs: Array.from({ length: 6 }, () => new Vector3()) };
  /** How each part lay when the body and the clothes were made. Whatever turns less from there looks better. */
  private readonly rest: Record<string, Quaternion>;

  constructor(people: People, dress: Dress) {
    super();
    this.dress = dress;
    const { role, black, nth } = dress;
    const w = clothesOf(black);
    this.rest = restOf(people, role);
    this.add(this.body, this.mantle);
    this.body.add(...Object.values(this.part));
    weapon(role, this.part.spear, w, this.put);
    if (role === 'knight' || role === 'rook') {
      this.body.add(this.shieldHolder);
      shield(role, this.shieldHolder, w, this.put);
    }
    for (const group of [this.part.spear, this.shieldHolder]) join(group);
    this.own = [...this.part.spear.children];
    this.traverse((o) => { if (o instanceof Mesh) o.castShadow = o.receiveShadow = true; });
    this.add(...dressed(people, role, black, nth, { ...this.part, mantle: this.mantle }, this.air));
    this.horse = role === 'knight' ? new Horse(people, black) : undefined;
    this.scale.set(SIZE[role][0], SIZE[role][1], SIZE[role][0]);
  }

  private own: Object3D[] = [];
  private bow: Group | undefined;
  private tied = new Map<number, Group>();
  /** What is in their hands: their own weapon, a bow, or their weapon and a free left hand. */
  carry(what: Carried): void {
    if (what === 'bow' && !this.bow) {
      this.bow = bow(this.dress.black);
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

  /** Where the hand with the reins is, in the space of the horse under this person. */
  reinHand(to: Vector3): Vector3 {
    return to.set(0, -0.06, 0.01).applyMatrix4(this.part.leftHand.matrix.compose(this.part.leftHand.position, this.part.leftHand.quaternion, this.part.leftHand.scale)).applyMatrix4(this.body.matrix);
  }

  private put = (to: Object3D, shape: BufferGeometry, material: Material, x = 0, y = 0, z = 0): Mesh => {
    const mesh = new Mesh(shape, material);
    mesh.position.set(x, y, z);
    to.add(mesh);
    return mesh;
  };
  /**
   * Takes up any stance. `seat` is how the saddle moves under somebody who rides.
   * `speed` is how fast the person is moving, in metres a second, and makes the cape trail behind.
   */
  take(stance: Stance, time: number, speed = 0, swirl = 0, seat?: Matrix4): void {
    const p = this.part;
    const breath = Math.sin(time * 1.5);
    const [over, aside] = stance.tip.map((n) => Math.abs(Math.sin(n))) as [number, number];
    const tipped = Math.max(over, aside);
    const alive = 1 - tipped;
    this.body.rotation.set(stance.tip[0], 0, stance.tip[1]);
    this.body.position.set(0, 0.165 * over ** 1.6 + 0.22 * aside ** 1.6, 0);
    this.body.updateMatrix();
    if (seat) this.body.matrix.premultiply(seat).decompose(this.body.position, this.body.quaternion, this.body.scale);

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
      const wrist = held.clone().addScaledVector(way, -0.082).addScaledVector(palm, -0.026).lerp(wristFree, 1 - on);
      way.lerp(wayFree, 1 - on).normalize();
      const line = wrist.clone().sub(joint);
      if (line.length() > 0.565) wrist.copy(joint).addScaledVector(line.normalize(), 0.565);
      const elbow = bendToward(joint, wrist, 0.3, 0.27, new Vector3(out * 0.55, -0.75, -0.4));
      const [arm, forearm, hand] = [p[`${side}Arm`], p[`${side}Forearm`], p[`${side}Hand`]];
      limb(hand, wrist, wrist.clone().add(way), aim.clone().multiplyScalar(on).add(new Vector3(out * 0.15, 0.3, 1).multiplyScalar(1 - on)));
      // The upper arm swings from the shoulder without turning about itself, and the forearm hinges from there.
      const upper = elbow.clone().sub(joint).normalize();
      const lower = wrist.clone().sub(elbow).normalize();
      const front = new Vector3();
      swung(p.chest.quaternion, this.rest[`${side}Arm`]!, upper, front);
      limb(arm, joint, elbow, front);
      front.applyQuaternion(new Quaternion().setFromUnitVectors(upper, lower));
      // What the hand turns, the forearm takes over half of.
      const palmed = AHEAD.clone().applyQuaternion(hand.quaternion);
      palmed.addScaledVector(lower, -palmed.dot(lower)).normalize();
      const twist = Math.atan2(new Vector3().crossVectors(front, palmed).dot(lower), front.dot(palmed));
      limb(forearm, elbow, wrist, front.applyAxisAngle(lower, Math.max(-1.9, Math.min(1.9, twist)) * 0.55));
      this.shoulder(side, joint, arm);
      return wrist;
    };
    const left = new Vector3(...stance.left);
    const leftWay = new Vector3(...stance.leftAim).normalize();
    hold('right', 0, 1 - free, new Vector3(...stance.right), new Vector3(-leftWay.x, leftWay.y, leftWay.z));
    const wrist = hold('left', stance.both[1], stance.both[0] * (1 - free), left, leftWay);
    this.shieldHolder.rotation.set(-stance.shield[1], stance.shield[0], 0, 'YXZ');
    this.shieldHolder.position.copy(wrist).add(new Vector3(0, 0, 0.09).applyEuler(this.shieldHolder.rotation));

    for (const [side, out, k] of [['left', 1, 0], ['right', -1, 1]] as const) {
      const ankle = new Vector3(stance.feet[k * 3]!, stance.feet[k * 3 + 1]!, stance.feet[k * 3 + 2]!);
      const turn = stance.toes[k]!;
      const hip = new Vector3(out * 0.095, -0.03, 0).applyEuler(p.hips.rotation).add(hips);
      this.leg(side, hip, ankle, new Vector3(Math.sin(turn) * 0.6, 0, 1), turn);
      // On tiptoe behind, flat on the ground in front.
      p[`${side}Foot`].rotation.x = ankle.y < 0 ? Math.min(1.3, -ankle.y * 4) : tipped > 0.3 ? 0.35 * tipped : stance.heels[k]! || Math.max(0, ankle.y - 0.1) * 5;
    }

    const { air, mantle } = this;
    air.up = alive;
    air.pushed = tipped > 0.5 ? 0 : Math.max(0, -Math.min(stance.feet[2], stance.feet[5]) - 0.06);
    air.flow = alive * Math.max(0, Math.min(1.15, speed / 4));
    air.aside = alive * swirl;
    // The mantle is held a little below the neck, and swings from there.
    const at = new Vector3(0, -0.035, 0).applyMatrix4(p.chest.matrix).applyMatrix4(this.body.matrix);
    const swing = new Quaternion().setFromAxisAngle(ACROSS, Math.max(0, Math.min(0.42, speed * 0.085)) + stance.chest[0] * 0.12 + Math.max(0, stance.chest[0] - 0.25) * 0.5);
    const turn = new Quaternion().setFromAxisAngle(UP, stance.chest[1] * 0.45);
    mantle.quaternion.identity().slerp(this.body.quaternion, tipped).multiply(turn).multiply(swing);
    mantle.position.copy(at).sub(new Vector3(0, 1.4, 0).applyQuaternion(mantle.quaternion));
  }

  /** The shoulder goes with the arm only part of the way. */
  private shoulder(side: 'left' | 'right', joint: Vector3, arm: Group): void {
    const group = this.part[`${side}Shoulder`];
    group.position.copy(joint);
    group.quaternion.copy(arm.quaternion).slerp(new Quaternion().multiplyQuaternions(this.part.chest.quaternion, this.rest[`${side}Arm`]!), 0.45);
  }
  private leg(side: 'left' | 'right', hip: Vector3, ankle: Vector3, forward: Vector3, turn: number): void {
    const knee = bendToward(hip, ankle, 0.43, 0.41, forward);
    const k = side === 'left' ? 0 : 3;
    for (const [i, joint] of [hip, knee, ankle].entries()) this.air.legs[k + i]!.copy(joint).applyMatrix4(this.body.matrix);
    limb(this.part[`${side}Thigh`], hip, knee, forward);
    limb(this.part[`${side}Shin`], knee, ankle, forward);
    this.part[`${side}Foot`].position.copy(ankle);
    this.part[`${side}Foot`].rotation.set(0, turn, 0);
  }
}

const UP = new Vector3(0, 1, 0);
const AHEAD = new Vector3(0, 0, 1);
const ACROSS = new Vector3(1, 0, 0);
/** Where a weapon that has been dropped comes to lie. */
const RESTS = { at: [-0.62, 0.03, 0.2] as const, aim: new Vector3(-0.5, 0, 0.86) };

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

/** Places a part that was built hanging down -y, with its front toward +z. */
const [axisX, axisY, axisZ, basis] = [new Vector3(), new Vector3(), new Vector3(), new Matrix4()];
function limb(part: Group, from: Vector3, to: Vector3, front: Vector3): void {
  axisY.copy(from).sub(to).normalize();
  axisX.crossVectors(axisY, front).normalize();
  axisZ.crossVectors(axisX, axisY);
  part.position.copy(from);
  part.quaternion.copy(new Quaternion().setFromRotationMatrix(basis.makeBasis(axisX, axisY, axisZ)));
}

/** Which way the front of a limb faces, once it has swung by the shortest way from how it lay to `down`. */
const [was, turned] = [new Vector3(), new Quaternion()];
function swung(from: Quaternion, rest: Quaternion, down: Vector3, front: Vector3): void {
  was.set(0, -1, 0).applyQuaternion(rest).applyQuaternion(from);
  turned.setFromUnitVectors(was, down);
  front.set(0, 0, 1).applyQuaternion(rest).applyQuaternion(from).applyQuaternion(turned);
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
