import type { Page } from "@playwright/test";

/** Audio is observed through a stub AudioContext that counts the nodes the synth creates. */
export const AUDIO_STUB = `
  window.__sounds = 0;
  class Param { setValueAtTime() {} exponentialRampToValueAtTime() {} }
  class Ctx {
    state = "running"; currentTime = 0; sampleRate = 8000; destination = {};
    resume() { return Promise.resolve(); } close() { return Promise.resolve(); }
    createGain() { return { gain: Object.assign(new Param(), { value: 0 }), connect() {} }; }
    createOscillator() { window.__sounds++; return { type: "", frequency: new Param(), connect() {}, start() {}, stop() {} }; }
    createBufferSource() { window.__sounds++; return { buffer: null, connect() {}, start() {}, stop() {} }; }
    createBiquadFilter() { return { type: "", frequency: { value: 0 }, Q: { value: 0 }, connect() {} }; }
    createBuffer(c, n) { return { getChannelData: () => new Float32Array(n) }; }
  }
  window.AudioContext = Ctx;
`;

export const sounds = (page: Page) => page.evaluate(() => (window as unknown as { __sounds: number }).__sounds);
