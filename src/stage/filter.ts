// The finish on the picture. It adds no strokes or lines: the look comes from the light and the shapes.
import { HalfFloatType, NoToneMapping, RenderPipeline, type Camera, type Node, type Scene, type WebGPURenderer } from 'three/webgpu';
import { Fn, float, luminance, max, mix, mrt, normalView, output, pass, rtt, sample, screenUV, smoothstep, sqrt, vec2, vec3, vec4 } from 'three/tsl';
import { ao } from 'three/examples/jsm/tsl/display/GTAONode.js';
import { bloom } from 'three/examples/jsm/tsl/display/BloomNode.js';
import { fxaa } from 'three/examples/jsm/tsl/display/FXAANode.js';
import { gaussianBlur } from 'three/examples/jsm/tsl/display/GaussianBlurNode.js';
import { light } from './light.ts';

export type StyleName = 'plain' | 'painted';

export class Filter {
  style: StyleName = 'plain';
  private readonly pipelines: Record<StyleName, RenderPipeline>;

  constructor(renderer: WebGPURenderer, scene: Scene, camera: Camera) {
    renderer.toneMapping = NoToneMapping;
    const view = pass(scene, camera);
    view.setMRT(mrt({ output, shape: vec4(normalView.mul(0.5).add(0.5), 0) }));
    const seen = view.getTextureNode('output');
    const shape = view.getTextureNode('shape');

    /** As film would record it, kept as square roots, which is nearer to how eyes see. */
    const film = (color: Node<'vec3'>) => {
      const c = max(color.mul(light.exposure), 0);
      return sqrt(c.mul(c.mul(2.51).add(0.03)).div(c.mul(c.mul(2.43).add(0.59)).add(0.14)).clamp(0, 1)) as Node<'vec3'>;
    };

    const plain = film(seen.rgb.add(bloom(seen, 0.32, 0.65, 1.1).rgb) as Node<'vec3'>);

    // Corners and cracks go dark, which separates one shape from the next.
    const corners = ao(view.getTextureNode('depth'), sample((at) => shape.sample(at as Node<'vec2'>).xyz.mul(2).sub(1).normalize() as never) as never, camera);
    corners.resolutionScale = 0.5;
    corners.radius.value = 0.55;
    corners.samples.value = 10;
    const dark = gaussianBlur(corners.getTextureNode() as never, null, 2) as unknown as Node<'vec4'>;
    const soft = bloom(seen, 0.3, 0.75, 1.1);
    const graded = Fn(() => {
      const c = film(seen.rgb.mul(mix(float(1), dark.r.pow(1.5), 0.95)).add(soft.rgb) as Node<'vec3'>).toVar();
      // Sink the shadows to real black, and keep the middle tones clean and rich.
      const l = luminance(c);
      c.mulAssign(smoothstep(0.0, 0.18, l).mul(0.72).add(0.28));
      c.assign(mix(vec3(luminance(c)), c, 0.86));
      const away = screenUV.sub(vec2(0.5, 0.52)).mul(vec2(1, 0.95)).length();
      return vec4(max(c.mul(float(1).sub(smoothstep(0.34, 0.8, away).mul(0.5))), 0), 1);
    });
    const smooth = fxaa(rtt(graded(), null, null, { type: HalfFloatType })) as unknown as Node<'vec4'>;
    this.pipelines = {
      plain: new RenderPipeline(renderer, vec4(plain.mul(plain), 1)),
      painted: new RenderPipeline(renderer, vec4(smooth.rgb.mul(smooth.rgb), 1)),
    };
  }

  render(): void {
    this.pipelines[this.style].render();
  }
}
