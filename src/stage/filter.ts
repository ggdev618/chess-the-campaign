// The finish on the picture: what a camera does and no more. Light comes out as film would record it, corners are a little darker, and edges are smooth.
import { HalfFloatType, NoToneMapping, RenderPipeline, type Camera, type Node, type Scene, type WebGPURenderer } from 'three/webgpu';
import { Fn, float, max, mix, mrt, normalView, output, pass, rtt, sample, screenUV, smoothstep, sqrt, vec2, vec4 } from 'three/tsl';
import { ao } from 'three/examples/jsm/tsl/display/GTAONode.js';
import { bloom } from 'three/examples/jsm/tsl/display/BloomNode.js';
import { fxaa } from 'three/examples/jsm/tsl/display/FXAANode.js';
import { gaussianBlur } from 'three/examples/jsm/tsl/display/GaussianBlurNode.js';
import { light } from './light.ts';

export class Filter {
  private readonly pipeline: RenderPipeline;

  constructor(renderer: WebGPURenderer, scene: Scene, camera: Camera) {
    renderer.toneMapping = NoToneMapping;
    const view = pass(scene, camera);
    view.setMRT(mrt({ output, shape: vec4(normalView.mul(0.5).add(0.5), 0) }));
    const seen = view.getTextureNode('output');
    const shape = view.getTextureNode('shape');

    /** As film would record it, kept as square roots, which is nearer to how eyes see. `unfilmed` in sky.ts goes the other way. */
    const film = (color: Node<'vec3'>) => {
      const c = max(color.mul(light.exposure), 0);
      return sqrt(c.mul(c.mul(2.51).add(0.03)).div(c.mul(c.mul(2.43).add(0.59)).add(0.14)).clamp(0, 1)) as Node<'vec3'>;
    };
    // Corners and cracks go dark, which separates one shape from the next.
    const corners = ao(view.getTextureNode('depth'), sample((at) => shape.sample(at as Node<'vec2'>).xyz.mul(2).sub(1).normalize() as never) as never, camera);
    corners.resolutionScale = 0.5;
    corners.radius.value = 0.55;
    corners.samples.value = 10;
    const dark = gaussianBlur(corners.getTextureNode() as never, null, 2) as unknown as Node<'vec4'>;
    // Only what is truly bright glows: sun on steel, and fire.
    const soft = bloom(seen, 0.12, 0.5, 3);
    const graded = Fn(() => {
      const c = film(seen.rgb.mul(mix(float(1), dark.r.pow(1.3), 0.85)).add(soft.rgb) as Node<'vec3'>);
      const away = screenUV.sub(vec2(0.5, 0.5)).length();
      return vec4(c.mul(float(1).sub(smoothstep(0.4, 0.8, away).mul(0.12))), 1);
    });
    const smooth = fxaa(rtt(graded(), null, null, { type: HalfFloatType })) as unknown as Node<'vec4'>;
    this.pipeline = new RenderPipeline(renderer, vec4(smooth.rgb.mul(smooth.rgb), 1));
  }

  render(): void { this.pipeline.render(); }
}
