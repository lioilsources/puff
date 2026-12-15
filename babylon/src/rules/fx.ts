// lib/game/fx/{screen_shake,particles,arcs,post_process}.dart without the drawing: the state the
// FX keep and how it evolves. Cosmetic only; it draws from its own random so seeded runs replay.
import type { Vec } from './vec';

export type FxRole = 'primary' | 'secondary' | 'accent' | 'glow' | 'hazard';
export const FX_ROLES: readonly FxRole[] = ['primary', 'secondary', 'accent', 'glow', 'hazard'];

/** Trauma-based screen shake (screen_shake.dart): shake = trauma², trauma decays linearly. */
export class ScreenShake {
  trauma = 0;
  private time = 0;
  private zoomPulse = 0;
  offset: Vec = { x: 0, y: 0 };
  angle = 0;

  constructor(
    private readonly random: () => number,
    readonly decay = 1.4,
    readonly maxOffset = 0.35,
    readonly maxAngle = 0.03,
    readonly frequency = 28,
  ) {}

  /** Multiply the camera zoom by this (1 = no pulse; < 1 shows more of the world). */
  get zoom(): number {
    return 1 - this.zoomPulse;
  }

  addTrauma(amount: number): void {
    this.trauma = Math.min(1, Math.max(0, this.trauma + amount));
  }

  addZoomPulse(amount: number): void {
    this.zoomPulse = Math.max(this.zoomPulse, Math.min(0.2, Math.max(0, amount)));
  }

  reset(): void {
    this.trauma = 0;
    this.zoomPulse = 0;
    this.offset = { x: 0, y: 0 };
    this.angle = 0;
  }

  update(dt: number): void {
    this.time += dt;
    this.trauma = Math.max(0, this.trauma - this.decay * dt);
    this.zoomPulse = Math.max(0, this.zoomPulse - dt * 0.6);
    const shake = this.trauma * this.trauma;
    if (shake <= 0) {
      this.offset = { x: 0, y: 0 };
      this.angle = 0;
      return;
    }
    const t = this.time * this.frequency;
    const r = this.random;
    this.offset = {
      x: this.maxOffset * shake * (Math.sin(t + 0.3) * 0.6 + (r() * 2 - 1) * 0.4),
      y: this.maxOffset * shake * (Math.sin(t * 1.3 + 2.1) * 0.6 + (r() * 2 - 1) * 0.4),
    };
    this.angle = this.maxAngle * shake * (Math.sin(t * 0.7) * 0.5 + (r() * 2 - 1) * 0.5);
  }
}

/** post_process.dart Shockwave: an expanding ring distortion in world space. */
export class Shockwave {
  t = 0;
  constructor(readonly position: Vec, readonly energy: number, readonly scale = 1) {}
  get duration(): number {
    return 0.45 + 0.45 * this.energy;
  }
  get progress(): number {
    return Math.min(1, Math.max(0, this.t / this.duration));
  }
  get finished(): boolean {
    return this.t >= this.duration;
  }
  /** Ring radius in meters. */
  get radius(): number {
    return (0.3 + 4.5 * this.energy) * this.scale * this.progress ** 0.6;
  }
  get strength(): number {
    const k = 1 - this.progress;
    return 0.018 * (0.3 + this.energy) * k * k;
  }
}

/** Shockwaves (at most 4, the shader's limit) and the whole-screen flash. */
export class PostState {
  readonly shockwaves: Shockwave[] = [];
  flash = 0;
  flashRole: FxRole = 'glow';

  addShockwave(position: Vec, energy: number, scale = 1): void {
    if (this.shockwaves.length >= 4) this.shockwaves.shift();
    this.shockwaves.push(new Shockwave({ ...position }, energy, scale));
  }

  addFlash(amount: number, role: FxRole): void {
    if (amount > this.flash) {
      this.flash = Math.min(1, Math.max(0, amount));
      this.flashRole = role;
    }
  }

  update(dt: number): void {
    for (const s of this.shockwaves) s.t += dt;
    for (let i = this.shockwaves.length - 1; i >= 0; i--) if (this.shockwaves[i].finished) this.shockwaves.splice(i, 1);
    this.flash = Math.max(0, this.flash - dt * 3.5);
  }

  clear(): void {
    this.shockwaves.length = 0;
    this.flash = 0;
  }
}

export interface EmitOptions {
  velocity?: Vec;
  count?: number;
  speed?: number;
  spread?: number;
  direction?: number;
  life?: number;
  size?: number;
  role?: FxRole;
  jitter?: number;
}

/** particles.dart: struct-of-arrays debris and sparks, recycled when full. */
export class Particles {
  readonly x: Float32Array;
  readonly y: Float32Array;
  readonly vx: Float32Array;
  readonly vy: Float32Array;
  readonly life: Float32Array;
  readonly maxLife: Float32Array;
  readonly size: Float32Array;
  readonly role: Uint8Array;
  count = 0;
  /** Linear damping of particle velocity per second. */
  damping = 1.2;
  /** Quality scale for every emit count (settings); capacity stays. */
  density = 1;

  constructor(private readonly random: () => number, readonly capacity = 1500) {
    this.x = new Float32Array(capacity);
    this.y = new Float32Array(capacity);
    this.vx = new Float32Array(capacity);
    this.vy = new Float32Array(capacity);
    this.life = new Float32Array(capacity);
    this.maxLife = new Float32Array(capacity);
    this.size = new Float32Array(capacity);
    this.role = new Uint8Array(capacity);
  }

  clear(): void {
    this.count = 0;
  }

  emit(position: Vec, o: EmitOptions = {}): void {
    const r = this.random;
    const n = Math.round((o.count ?? 8) * this.density);
    const speed = o.speed ?? 2;
    const spread = o.spread ?? Math.PI * 2;
    const base = o.direction ?? 0;
    const life = o.life ?? 0.6;
    const size = o.size ?? 0.06;
    const jitter = o.jitter ?? 0.05;
    const role = Math.max(0, FX_ROLES.indexOf(o.role ?? 'glow'));
    for (let i = 0; i < n; i++) {
      if (this.count >= this.capacity) this.kill(Math.floor(r() * this.capacity));
      const k = this.count++;
      const angle = base + (r() - 0.5) * spread;
      const s = speed * (0.4 + r() * 0.8);
      this.x[k] = position.x + (r() - 0.5) * jitter;
      this.y[k] = position.y + (r() - 0.5) * jitter;
      this.vx[k] = (o.velocity?.x ?? 0) + Math.cos(angle) * s;
      this.vy[k] = (o.velocity?.y ?? 0) + Math.sin(angle) * s;
      const l = life * (0.6 + r() * 0.8);
      this.life[k] = l;
      this.maxLife[k] = l;
      this.size[k] = size * (0.6 + r() * 0.8);
      this.role[k] = role;
    }
  }

  private kill(i: number): void {
    const last = this.count - 1;
    if (i !== last) {
      this.x[i] = this.x[last];
      this.y[i] = this.y[last];
      this.vx[i] = this.vx[last];
      this.vy[i] = this.vy[last];
      this.life[i] = this.life[last];
      this.maxLife[i] = this.maxLife[last];
      this.size[i] = this.size[last];
      this.role[i] = this.role[last];
    }
    this.count = last;
  }

  /** gravityY: the environment's, particles feel half of it. */
  update(dt: number, gravityY: number): void {
    const k = Math.max(0, 1 - this.damping * dt);
    const g = gravityY * 0.5 * dt;
    let i = 0;
    while (i < this.count) {
      this.life[i] -= dt;
      if (this.life[i] <= 0) {
        this.kill(i);
        continue;
      }
      this.vx[i] *= k;
      this.vy[i] = this.vy[i] * k + g;
      this.x[i] += this.vx[i] * dt;
      this.y[i] += this.vy[i] * dt;
      i++;
    }
  }
}

export interface Arc {
  points: Vec[];
  energy: number;
  life: number;
  maxLife: number;
}

/** arcs.dart: short-lived lightning polylines (chain spark, plasma arcs). */
export class Arcs {
  readonly list: Arc[] = [];
  add(points: readonly Vec[], energy: number, life = 0.28): void {
    this.list.push({ points: points.map((p) => ({ ...p })), energy, life, maxLife: life });
  }
  update(dt: number): void {
    for (const a of this.list) a.life -= dt;
    for (let i = this.list.length - 1; i >= 0; i--) if (this.list[i].life <= 0) this.list.splice(i, 1);
  }
  clear(): void {
    this.list.length = 0;
  }
}
