// lib/game/fx/audio.dart + fx/jukebox.dart on Web Audio.
// SFX: the 21 WAVs are fetched after the first frame and decoded once the AudioContext exists. Browsers only
// start one inside a user gesture, so unlock() runs on the first pointer or key press (the PLAY tap at the
// latest); until then everything here is silent.
// Music: one theme per environment, a menu theme, a game-over sting; which track is jukebox.ts. Two
// <audio> elements stream the OGGs (a decoded two-minute loop would be ~50 MB) and cross-fade through gain
// nodes. Both are started inside the unlocking gesture, so iOS lets them play later without one. A browser
// that cannot play Ogg Vorbis (older Safari) gets no music, the SFX still play.
import type { ExplosionKind } from '../rules/modifier';
import { Jukebox, TRACKS, type Track } from '../rules/jukebox';
import { gameRandom, type GameRandom } from '../rules/random';
import { tuning as T, type EnvironmentKind } from '../rules/tuning';

export type AudioPhase = 'menu' | 'playing' | 'paused' | 'over';

const SFX = [
  'charge_1', 'charge_2', 'charge_3', 'charge_4', 'charge_5', 'release_low', 'release_mid', 'release_high',
  'release_water_low', 'release_water_mid', 'release_water_high', 'fizzle', 'implosion', 'fracture_1',
  'fracture_2', 'fracture_3', 'arc', 'core_hit', 'ui_click', 'game_over', 'release_boom',
] as const;
type Sfx = (typeof SFX)[number];

/** AudioPool maxPlayers in audio.dart. */
const VOICES: Partial<Record<Sfx, number>> = { fracture_1: 3, fracture_2: 3, fracture_3: 3, arc: 3, ui_click: 2 };

export class GameAudio {
  /** Settings: SFX and music. */
  sound = true;
  private musicOn = true;

  private ctx: AudioContext | null = null;
  private readonly raw = new Map<Sfx, Promise<ArrayBuffer | null>>();
  private readonly buffers = new Map<Sfx, AudioBuffer>();
  private readonly voices = new Map<Sfx, number>();
  private readonly random: GameRandom = gameRandom();

  private chargeStage = 0;
  private charge: { src: AudioBufferSourceNode; gain: GainNode } | null = null;

  // Music.
  private readonly rules = new Jukebox(gameRandom());
  private readonly oggOk: boolean;
  private decks: { el: HTMLAudioElement; gain: GainNode }[] = [];
  private live = 0;
  private track: Track | null = null;
  private sting: AudioBuffer | null = null;
  private suspended = false;
  private phase: AudioPhase = 'menu';
  private env: EnvironmentKind = 'vacuum';
  private toast = 0;
  /** The looping track that is audible right now. */
  nowPlaying: Track | null = null;

  constructor(private readonly base: string) {
    this.oggOk = typeof document !== 'undefined' && document.createElement('audio').canPlayType('audio/ogg; codecs="vorbis"') !== '';
  }

  /** Fetches the SFX files (not decoded yet); call after the first frame. */
  prefetch(): void {
    for (const name of SFX) {
      if (this.raw.has(name)) continue;
      this.raw.set(name, fetch(`${this.base}${name}.wav`).then((r) => (r.ok ? r.arrayBuffer() : null), () => null));
    }
  }

  /** First user gesture: create and start the context, bless the music decks. Safe to call every time. */
  unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended' && !this.suspended) void this.ctx.resume();
      return;
    }
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    this.ctx = ctx;
    void ctx.resume();
    this.prefetch();
    for (const name of SFX) {
      void this.raw.get(name)!.then(async (data) => {
        if (!data) return;
        try {
          this.buffers.set(name, await ctx.decodeAudioData(data));
        } catch {
          // a file that does not decode stays silent
        }
      });
    }
    if (this.oggOk) {
      this.decks = [0, 1].map(() => {
        const el = new Audio();
        el.preload = 'none';
        el.crossOrigin = 'anonymous';
        const gain = ctx.createGain();
        gain.gain.value = 0;
        ctx.createMediaElementSource(el).connect(gain).connect(ctx.destination);
        // iOS: an element started inside a gesture may play later without one (the sting is the smallest file).
        el.src = this.url(TRACKS.find((t) => t.id === 'game_over')!);
        el.muted = true;
        const blessing = el.src;
        void el.play().then(() => {
          if (el.src === blessing) el.pause();
          el.muted = false;
        }, () => (el.muted = false));
        return { el, gain };
      });
      void fetch(this.url(TRACKS.find((t) => t.id === 'game_over')!))
        .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
        .then((d) => ctx.decodeAudioData(d))
        .then((b) => (this.sting = b), () => undefined);
    }
    this.sync(T.musicCrossfade);
  }

  private get running(): boolean {
    return this.ctx !== null && this.ctx.state === 'running';
  }

  private play(name: Sfx, volume: number, loop = false): { src: AudioBufferSourceNode; gain: GainNode } | null {
    const ctx = this.ctx;
    const buffer = this.buffers.get(name);
    if (!this.sound || !ctx || !this.running || !buffer) return null;
    const max = VOICES[name];
    const busy = this.voices.get(name) ?? 0;
    if (max !== undefined && busy >= max) return null;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = loop;
    const gain = ctx.createGain();
    gain.gain.value = Math.min(1, Math.max(0, volume));
    src.connect(gain).connect(ctx.destination);
    this.voices.set(name, busy + 1);
    src.onended = () => this.voices.set(name, Math.max(0, (this.voices.get(name) ?? 1) - 1));
    src.start();
    return { src, gain };
  }

  click(): void {
    this.play('ui_click', 0.6);
  }

  onExplosion(kind: ExplosionKind, energy: number, env: EnvironmentKind, heat: number): void {
    if (kind === 'fizzle') return void this.play('fizzle', 0.7);
    if (kind === 'implosion') return void this.play('implosion', 0.8);
    const tier = energy < 0.35 ? 'low' : energy < 0.7 ? 'mid' : 'high';
    this.play(env === 'water' ? `release_water_${tier}` : `release_${tier}`, 0.45 + 0.55 * energy);
    // Late in a run a big release gets a low boom under it.
    if (energy * (1 + heat) > T.boomThreshold) this.play('release_boom', 0.5 + 0.5 * Math.min(1, Math.max(0, heat)));
  }

  onFracture(): void {
    this.play((['fracture_1', 'fracture_2', 'fracture_3'] as const)[this.random.nextInt(3)], 0.55);
  }

  onArc(energy: number): void {
    this.play('arc', 0.5 + 0.3 * energy);
  }

  onCoreHit(): void {
    this.play('core_hit', 0.9);
  }

  /** Charge loop: five pre-baked loops, switched as the cloud's energy rises; null = no cloud. */
  updateCharge(energy: number | null): void {
    const stage = energy === null || !this.sound || !this.running ? 0 : 1 + Math.min(4, Math.max(0, Math.floor(energy * 4.999)));
    if (stage === this.chargeStage) return;
    this.chargeStage = stage;
    this.stopCharge();
    if (stage > 0) this.charge = this.play(`charge_${stage}` as Sfx, 0.45, true);
  }

  private stopCharge(): void {
    this.charge?.src.stop();
    this.charge = null;
  }

  set soundEnabled(v: boolean) {
    this.sound = v;
    if (!v) this.updateCharge(null);
  }

  // ── Music ──────────────────────────────────────────────────────────────

  set musicEnabled(v: boolean) {
    if (v === this.musicOn) return;
    this.musicOn = v;
    this.sync(T.musicOffFade);
  }

  /** With music on, the sting ends the run instead of the SFX game-over sound. */
  get playsSting(): boolean {
    return this.musicActive;
  }

  private get musicActive(): boolean {
    return this.musicOn && this.ctx !== null && this.decks.length > 0;
  }

  setPhase(phase: AudioPhase, env: EnvironmentKind): void {
    const was = this.phase;
    const wasEnv = this.env;
    this.phase = phase;
    this.env = env;
    if (phase !== 'playing') this.updateCharge(null);
    if (phase === was && env === wasEnv) return;
    this.sync(T.musicDuckFade);
    if (phase === 'over') {
      if (this.playsSting) this.playSting();
      else this.play('game_over', 0.8);
    }
  }

  /** Jump to the other track of the current environment. */
  skip(): void {
    const env = this.track?.environment;
    if (!this.musicActive || !env) return;
    this.crossfadeTo(this.rules.next(env), T.musicSkipFade);
  }

  /** The tab went to the background. */
  suspend(v: boolean): void {
    if (this.suspended === v) return;
    this.suspended = v;
    const el = this.decks[this.live]?.el;
    if (v) {
      el?.pause();
      void this.ctx?.suspend();
    } else {
      void this.ctx?.resume();
      if (el && this.track) void el.play().catch(() => undefined);
    }
  }

  /** `♪ TITLE` while a freshly started track is announced, else empty; and its opacity. */
  get toastText(): string {
    const title = this.nowPlaying?.title ?? '';
    return this.toast > 0 && title !== '' ? `♪ ${title.toUpperCase()}` : '';
  }

  get toastOpacity(): number {
    return Math.min(1, Math.max(0, this.toast / T.musicToastFade));
  }

  update(dt: number): void {
    if (this.toast > 0) this.toast = Math.max(0, this.toast - dt);
  }

  private url(t: Track): string {
    return `${this.base}music/${t.id}.ogg`;
  }

  private get volume(): number {
    const ducked = this.phase === 'paused' || this.phase === 'over';
    return T.musicVolume * (ducked ? T.musicDuck : 1);
  }

  /** What the phase wants to hear; a run keeps its track while the environment stays (jukebox.dart). */
  private wanted(): Track | null {
    if (!this.musicActive) return null;
    if (this.phase === 'menu') return TRACKS[0];
    const cur = this.track;
    return cur !== null && cur.environment === this.env ? cur : this.rules.pickFor(this.env);
  }

  private sync(fade: number): void {
    if (!this.ctx) return;
    const wanted = this.wanted();
    if (wanted !== this.track) return this.crossfadeTo(wanted, wanted === null ? fade : T.musicCrossfade);
    const deck = this.decks[this.live];
    if (deck && this.track) this.ramp(deck.gain, this.volume, fade);
  }

  private ramp(gain: GainNode, to: number, seconds: number): void {
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    gain.gain.cancelScheduledValues(now);
    gain.gain.setValueAtTime(gain.gain.value, now);
    gain.gain.linearRampToValueAtTime(to, now + Math.max(0.01, seconds));
  }

  private crossfadeTo(track: Track | null, fade: number): void {
    const out = this.decks[this.live];
    if (out && this.track) {
      this.ramp(out.gain, 0, fade);
      const el = out.el;
      setTimeout(() => {
        if (this.decks[this.live]?.el !== el) el.pause();
      }, fade * 1000 + 50);
    }
    this.track = track;
    this.nowPlaying = null;
    if (track === null) return;
    this.live = 1 - this.live;
    const deck = this.decks[this.live];
    if (!deck) return;
    deck.el.src = this.url(track);
    deck.el.loop = track.loops;
    deck.gain.gain.cancelScheduledValues(0);
    deck.gain.gain.value = 0;
    if (this.suspended) return;
    void deck.el.play().then(
      () => {
        if (this.track !== track) return;
        this.ramp(deck.gain, this.volume, fade);
        this.nowPlaying = track;
        this.toast = this.phase === 'menu' ? 0 : T.musicToastSeconds;
      },
      () => {
        // a track that cannot play is skipped; the game goes on without it
      },
    );
  }

  private playSting(): void {
    const ctx = this.ctx;
    if (!ctx || !this.sting || this.suspended) return;
    const src = ctx.createBufferSource();
    src.buffer = this.sting;
    const gain = ctx.createGain();
    gain.gain.value = T.musicVolume;
    src.connect(gain).connect(ctx.destination);
    src.start();
  }
}
