// lib/game/sim/ripples.dart: expanding surface rings left by detonations in water.
import { tuning } from './tuning';
import { vec, type Vec } from './vec';

export class WaterRipple {
  age = 0;
  readonly position: Vec;

  /** strength: 0..1, scaled from the blast that produced it. */
  constructor(position: Vec, readonly strength: number) {
    this.position = vec(position.x, position.y);
  }

  /** Metres from the impact point. */
  get radius(): number { return this.age * tuning.waterRippleSpeed; }

  /** Amplitude left: 1 at birth, 0 at the end of its life. */
  get fade(): number {
    const t = Math.min(1, Math.max(0, this.age / tuning.waterRippleLife));
    return (1 - t) ** 1.5;
  }

  get finished(): boolean { return this.age >= tuning.waterRippleLife; }
}

/** The rings on the water, capped at MAX (the shader takes a fixed number); the oldest makes way. */
export class WaterRipples {
  static readonly MAX = 3;
  readonly active: WaterRipple[] = [];

  add(position: Vec, strength: number): void {
    if (this.active.length >= WaterRipples.MAX) this.active.shift();
    this.active.push(new WaterRipple(position, strength));
  }

  update(dt: number): void {
    if (this.active.length === 0) return;
    for (const r of this.active) r.age += dt;
    for (let i = this.active.length - 1; i >= 0; i--) if (this.active[i].finished) this.active.splice(i, 1);
  }

  clear(): void { this.active.length = 0; }

  at(i: number): WaterRipple | null { return i < this.active.length ? this.active[i] : null; }
}

/**
 * force_fields.dart _rockOnRipples, per kg: a body is drawn toward the oncoming crest, then pushed
 * out behind it. Zero away from the ring front.
 */
export function rippleNudge(r: WaterRipple, bodyPos: Vec): Vec {
  const dx = bodyPos.x - r.position.x;
  const dy = bodyPos.y - r.position.y;
  const distance = Math.hypot(dx, dy);
  const offset = distance - r.radius;
  const width = tuning.waterRippleWidth;
  if (distance < 1e-3 || Math.abs(offset) >= width) return { x: 0, y: 0 };
  const k = (tuning.waterRippleNudge * r.fade * r.strength * -Math.sin((Math.PI * offset) / width)) / distance;
  return { x: dx * k, y: dy * k };
}
