import { type Prefs, prefsStore } from "./prefs.ts";

/** Sound names. Every one is synthesized with Web Audio: there are no audio files, hosts or trackers. */
export type SoundName =
  | "deal"
  | "play"
  | "collect"
  | "move"
  | "capture"
  | "dice"
  | "tile"
  | "turn"
  | "pisti"
  | "win"
  | "round"
  | "error";

interface Tone {
  /** Start offset (s), frequency (Hz) or [from, to], length (s), peak gain, wave. */
  at: number;
  freq: number | [number, number];
  dur: number;
  gain: number;
  type?: OscillatorType;
}
interface Noise {
  at: number;
  dur: number;
  gain: number;
  /** Band-pass centre (Hz). */
  centre: number;
}

const SOUNDS: Record<SoundName, { tones?: Tone[]; noise?: Noise[]; gap: number }> = {
  deal: { noise: [{ at: 0, dur: 0.06, gain: 0.5, centre: 3200 }], gap: 40 },
  play: {
    noise: [{ at: 0, dur: 0.05, gain: 0.7, centre: 1800 }],
    tones: [{ at: 0, freq: [220, 120], dur: 0.07, gain: 0.25 }],
    gap: 60,
  },
  collect: {
    noise: [{ at: 0, dur: 0.18, gain: 0.4, centre: 2400 }],
    tones: [{ at: 0.02, freq: [300, 520], dur: 0.15, gain: 0.12, type: "triangle" }],
    gap: 200,
  },
  move: {
    tones: [{ at: 0, freq: [180, 110], dur: 0.09, gain: 0.35, type: "triangle" }],
    noise: [{ at: 0, dur: 0.03, gain: 0.3, centre: 900 }],
    gap: 60,
  },
  capture: {
    tones: [
      { at: 0, freq: [200, 90], dur: 0.14, gain: 0.4, type: "triangle" },
      { at: 0.05, freq: 140, dur: 0.1, gain: 0.2, type: "square" },
    ],
    noise: [{ at: 0, dur: 0.06, gain: 0.5, centre: 1200 }],
    gap: 90,
  },
  dice: {
    noise: [0, 0.07, 0.15, 0.24, 0.31].map((at) => ({ at, dur: 0.04, gain: 0.45, centre: 2000 + at * 2500 })),
    gap: 450,
  },
  tile: {
    tones: [{ at: 0, freq: [900, 500], dur: 0.05, gain: 0.3, type: "triangle" }],
    noise: [{ at: 0, dur: 0.025, gain: 0.5, centre: 3600 }],
    gap: 50,
  },
  turn: {
    tones: [
      { at: 0, freq: 660, dur: 0.12, gain: 0.22, type: "sine" },
      { at: 0.1, freq: 880, dur: 0.16, gain: 0.22, type: "sine" },
    ],
    gap: 1500,
  },
  pisti: {
    tones: [523, 659, 784, 1047].map((freq, i) => ({
      at: i * 0.07,
      freq,
      dur: 0.22,
      gain: 0.2,
      type: "triangle" as const,
    })),
    gap: 600,
  },
  win: {
    tones: [523, 659, 784, 1047, 1319].map((freq, i) => ({
      at: i * 0.09,
      freq,
      dur: 0.3,
      gain: 0.2,
      type: "triangle" as const,
    })),
    gap: 1500,
  },
  round: {
    tones: [
      { at: 0, freq: 440, dur: 0.14, gain: 0.2 },
      { at: 0.12, freq: 587, dur: 0.2, gain: 0.2 },
    ],
    gap: 800,
  },
  error: {
    tones: [
      { at: 0, freq: 160, dur: 0.16, gain: 0.3, type: "sawtooth" },
      { at: 0.12, freq: 120, dur: 0.18, gain: 0.3, type: "sawtooth" },
    ],
    gap: 400,
  },
};

/** The slice of AudioContext the service needs, so tests can pass a recorder. */
export interface AudioContextLike {
  state: string;
  currentTime: number;
  sampleRate: number;
  destination: unknown;
  resume(): Promise<void>;
  close(): Promise<void>;
  createGain(): {
    gain: {
      value: number;
      setValueAtTime(v: number, t: number): void;
      exponentialRampToValueAtTime(v: number, t: number): void;
    };
    connect(n: unknown): void;
  };
  createOscillator(): {
    type: string;
    frequency: { setValueAtTime(v: number, t: number): void; exponentialRampToValueAtTime(v: number, t: number): void };
    connect(n: unknown): void;
    start(t: number): void;
    stop(t: number): void;
  };
  createBufferSource(): { buffer: unknown; connect(n: unknown): void; start(t: number): void; stop(t: number): void };
  createBiquadFilter(): { type: string; frequency: { value: number }; Q: { value: number }; connect(n: unknown): void };
  createBuffer(channels: number, length: number, rate: number): { getChannelData(c: number): Float32Array };
}

export interface AudioServiceOptions {
  createContext?: () => AudioContextLike | null;
  getPrefs?: () => Prefs;
  now?: () => number;
}

/** Lazy, rate-limited synth player. Nothing is created until unlock() runs from a user gesture. */
export class AudioService {
  private ctx: AudioContextLike | null = null;
  private noiseBuffer: { getChannelData(c: number): Float32Array } | null = null;
  private readonly last = new Map<SoundName, number>();
  private lastAny = 0;
  private readonly createContext: () => AudioContextLike | null;
  private readonly getPrefs: () => Prefs;
  private readonly now: () => number;
  /** Count of sounds actually started (exposed for tests and diagnostics). */
  played = 0;

  constructor(options: AudioServiceOptions = {}) {
    this.createContext =
      options.createContext ??
      (() => {
        const Ctor =
          typeof window === "undefined"
            ? undefined
            : ((window as unknown as { AudioContext?: new () => AudioContextLike }).AudioContext ??
              (window as unknown as { webkitAudioContext?: new () => AudioContextLike }).webkitAudioContext);
        return Ctor ? new Ctor() : null;
      });
    this.getPrefs = options.getPrefs ?? prefsStore.get;
    this.now = options.now ?? (() => performance.now());
  }

  /** Call from a user gesture (pointerdown, keydown). Creates or resumes the context; safe to repeat. */
  unlock(): void {
    try {
      this.ctx ??= this.createContext();
      if (this.ctx && this.ctx.state === "suspended") void this.ctx.resume().catch(() => {});
    } catch {
      this.ctx = null;
    }
  }

  get ready(): boolean {
    return this.ctx !== null && this.ctx.state === "running";
  }

  /** Plays a sound unless sound is off, the context is not unlocked yet, or the same sound just played. */
  play(name: SoundName): boolean {
    const prefs = this.getPrefs();
    if (!prefs.soundEnabled || prefs.volume <= 0) return false;
    if (name === "turn" && !prefs.turnSound) return false;
    const ctx = this.ctx;
    if (ctx?.state !== "running") return false;
    const spec = SOUNDS[name];
    const t = this.now();
    // Per-sound spacing plus a global floor so bursts of events never stack into noise.
    if (t - (this.last.get(name) ?? -Infinity) < spec.gap || t - this.lastAny < 30) return false;
    this.last.set(name, t);
    this.lastAny = t;
    try {
      this.render(ctx, spec, prefs.volume);
      this.played += 1;
      return true;
    } catch {
      return false;
    }
  }

  private render(ctx: AudioContextLike, spec: (typeof SOUNDS)[SoundName], volume: number): void {
    const t0 = ctx.currentTime;
    const master = ctx.createGain();
    master.gain.value = Math.min(1, Math.max(0, volume)) * 0.8;
    master.connect(ctx.destination);
    for (const tone of spec.tones ?? []) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = tone.type ?? "sine";
      const [from, to] = Array.isArray(tone.freq) ? tone.freq : [tone.freq, tone.freq];
      osc.frequency.setValueAtTime(from, t0 + tone.at);
      if (to !== from) osc.frequency.exponentialRampToValueAtTime(to, t0 + tone.at + tone.dur);
      gain.gain.setValueAtTime(tone.gain, t0 + tone.at);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + tone.at + tone.dur);
      osc.connect(gain);
      gain.connect(master);
      osc.start(t0 + tone.at);
      osc.stop(t0 + tone.at + tone.dur + 0.02);
    }
    for (const n of spec.noise ?? []) {
      this.noiseBuffer ??= (() => {
        const buffer = ctx.createBuffer(1, Math.max(1, Math.floor(ctx.sampleRate * 0.4)), ctx.sampleRate);
        const data = buffer.getChannelData(0);
        for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
        return buffer;
      })();
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filter = ctx.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.value = n.centre;
      filter.Q.value = 1.2;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(n.gain, t0 + n.at);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + n.at + n.dur);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(master);
      src.start(t0 + n.at);
      src.stop(t0 + n.at + n.dur + 0.02);
    }
  }

  /** Releases the audio context (page leaves the table). A later unlock() makes a fresh one. */
  dispose(): void {
    const ctx = this.ctx;
    this.ctx = null;
    this.noiseBuffer = null;
    this.last.clear();
    if (ctx) void ctx.close().catch(() => {});
  }
}

export const audio = new AudioService();
