// Takes the place of a very large library in the browser. The narrator needs four names from it, and none of what they do:
// voice.worker.ts runs the model by itself. See `alias` in vite.config.ts.
export const env = { backends: { onnx: { wasm: {} } } };
export class StyleTextToSpeech2Model {}
export class AutoTokenizer {}
export class Tensor {}
export class RawAudio {}
