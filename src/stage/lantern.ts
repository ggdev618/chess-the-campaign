// The one warm light: a lantern swinging on an iron hook beside the soldier.
import { BoxGeometry, CatmullRomCurve3, Color, ConeGeometry, CylinderGeometry, Group, Mesh, MeshBasicNodeMaterial, PointLight, SphereGeometry, TorusGeometry, TubeGeometry, Vector3 } from 'three/webgpu';
import { color, mix, positionLocal, smoothstep } from 'three/tsl';
import { groundHeight } from './land.ts';
import { light } from './light.ts';
import { cloth, inked, steel } from './material.ts';

/** Marks whatever throws a shadow by lamplight. */
export const LAMPLIT = 3;

export class Lantern extends Group {
  private readonly hanging = new Group();
  private still = false;
  private readonly flame: Mesh;
  private readonly glow = new PointLight(new Color('#ff8a34'), 1, 14, 1.7);

  /** On its hook, or standing on the ground. */
  constructor(x: number, z: number, standing = false) {
    super();
    const iron = cloth([0.012, 0.012, 0.016], { worn: 0.5 });
    const pole = new CatmullRomCurve3([[0, -0.1, 0], [0, 0.7, 0], [0, 1.16, 0], [-0.05, 1.3, 0], [-0.17, 1.32, 0], [-0.23, 1.24, 0]].map(([a, b, c]) => new Vector3(a, b, c)));
    if (standing) {
      this.still = true;
      this.hanging.position.y = 0.52;
      this.hanging.scale.setScalar(1.75);
      this.glow.color.set('#ffa552');
      this.glow.castShadow = true;
      this.glow.shadow.mapSize.set(512, 512);
      this.glow.shadow.camera.near = 0.25;
      this.glow.shadow.camera.layers.set(LAMPLIT);
      this.glow.shadow.autoUpdate = false;
      this.glow.shadow.bias = -0.004;
      this.glow.shadow.normalBias = 0.03;
    } else {
      this.add(new Mesh(new TubeGeometry(pole, 40, 0.011, 8), iron));
      this.hanging.position.set(-0.23, 1.235, 0);
    }
    const add = (shape: ConstructorParameters<typeof Mesh>[0], y: number, material: Mesh['material'] = iron, sideways = 0, deep = 0) => {
      const mesh = new Mesh(shape, material);
      mesh.position.set(sideways, y, deep);
      this.hanging.add(mesh);
      return mesh;
    };
    const metal = steel({ shine: 0.25, tint: [0.7, 0.55, 0.38] });
    add(new TorusGeometry(0.02, 0.0035, 6, 16), -0.015);
    add(new ConeGeometry(0.062, 0.055, 6), -0.062, metal);
    add(new CylinderGeometry(0.066, 0.066, 0.008, 6), -0.092, metal);
    add(new CylinderGeometry(0.056, 0.062, 0.02, 6), -0.235, metal);
    for (let i = 0; i < 6; i++) {
      const angle = (i / 6) * Math.PI * 2 + Math.PI / 6;
      add(new BoxGeometry(0.006, 0.14, 0.006), -0.163, iron, Math.sin(angle) * 0.053, Math.cos(angle) * 0.053);
    }
    const fire = new MeshBasicNodeMaterial({ fog: false });
    fire.colorNode = mix(color('#ffe9a8').mul(6), color('#ff7a1c').mul(3.4), smoothstep(-0.6, 1, positionLocal.y.mul(22)));
    this.flame = add(new SphereGeometry(0.02, 14, 12).scale(1, 2.1, 1), -0.172, inked(fire, 0));
    this.glow.position.y = -0.165;
    this.hanging.add(this.glow);
    this.add(this.hanging);
    this.position.set(x, groundHeight(x, z), z);
    this.traverse((o) => { if (o instanceof Mesh && o !== this.flame) o.castShadow = !standing; });
  }

  /** The same light, but from a fire: no lamp to be seen, higher up and stronger. */
  private strength = 1;
  as(kind: 'lantern' | 'carried' | 'fire'): void {
    const fire = kind === 'fire';
    this.hanging.position.y = fire ? 0.95 : 0.52;
    this.strength = { fire: 2.1, lantern: 1, carried: 0.42 }[kind];
    for (const child of this.hanging.children) if (child !== this.glow) child.visible = !fire;
  }

  swing(time: number, shadows = true): void {
    if (this.still) this.glow.shadow.needsUpdate = shadows;
    const flicker = 0.86 + 0.1 * Math.sin(time * 9.7) * Math.sin(time * 6.1) + 0.06 * Math.sin(time * 23);
    this.glow.intensity = light.lantern.value * flicker * 0.32 * this.strength;
    this.flame.scale.set(0.95 + 0.1 * Math.sin(time * 17), 0.8 + flicker * 0.3, 1);
    if (!this.still) this.hanging.rotation.set(0.1 * Math.sin(time * 1.9), 0, 0.14 * Math.sin(time * 1.55 + 0.6));
  }
}
