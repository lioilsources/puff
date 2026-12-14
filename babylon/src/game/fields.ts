// lib/game/physics/modifiers.dart + force_fields.dart: what a release does per modifier, and the
// per-step forces (gravity wells, wind, water ripples, plasma arcs). The math is in rules/; this
// file only applies it to planck bodies.
import { Vec2, type Body } from 'planck';
import { radiusOfEffect } from '../rules/blast';
import { chainOrder, GravityWell, type ExplosionKind, type ModifierKind } from '../rules/modifier';
import type { GameRandom } from '../rules/random';
import { rippleNudge, WaterRipples } from '../rules/ripples';
import { canFracture } from '../rules/shapes';
import { tuning as T, windAt, type Environment } from '../rules/tuning';
import type { Vec } from '../rules/vec';
import type { ShapeData } from './physics';

export interface DetonateOptions {
  directionSign?: number;
  impulseMultiplier?: number;
  filter?: (d: ShapeData) => boolean;
}

/** What the fields need from the game. */
export interface FieldHost {
  readonly random: GameRandom;
  readonly playing: boolean;
  shapes(): [Body, ShapeData][];
  detonate(pos: Vec, energy: number, kind: ExplosionKind, o?: DetonateOptions): void;
  onImpulse(magnitude: number): void;
  onArc(points: Vec[], energy: number): void;
}

interface Delayed {
  remaining: number;
  action: () => void;
}

const pos = (b: Body): Vec => {
  const p = b.getPosition();
  return { x: p.x, y: p.y };
};

export class Fields {
  modifier: ModifierKind = 'pressure';
  readonly wells: GravityWell[] = [];
  readonly ripples = new WaterRipples();
  private scheduled: Delayed[] = [];
  private clock = 0;
  private ambientCooldown = 2;

  constructor(private readonly host: FieldHost, private env: Environment) {}

  /** Seconds since reset; the wind phase (the air background drifts with it). */
  get time(): number {
    return this.clock;
  }

  reset(env: Environment): void {
    this.env = env;
    this.wells.length = 0;
    this.scheduled = [];
    this.ripples.clear();
    this.clock = 0;
    this.ambientCooldown = 2;
  }

  /** ModifierSystem.release: one cloud let go at pos with the given energy. */
  release(p: Vec, energy: number, fizzle: boolean): void {
    const h = this.host;
    if (fizzle) return this.boom(p, energy, 'fizzle');
    switch (this.modifier) {
      case 'pressure':
        return this.boom(p, energy, 'pressure');
      case 'implosion': {
        this.boom(p, energy, 'implosion', { directionSign: -1, impulseMultiplier: T.implosionPullMultiplier });
        const origin = { ...p };
        this.scheduled.push({ remaining: T.implosionPopDelay, action: () => this.boom(origin, energy * T.implosionPopFraction, 'pressure') });
        return;
      }
      case 'magnet':
        return this.boom(p, energy, 'magnet', { impulseMultiplier: T.magnetMultiplier, filter: (d) => d.spec.material === 'metal' });
      case 'gravityWell':
        this.boom(p, energy * T.wellPopFraction, 'gravityWell');
        this.wells.push(new GravityWell(p, T.wellStrength * (0.4 + energy), radiusOfEffect(T.blast, energy) * 0.9, T.wellDurationMin + T.wellDurationPerEnergy * energy));
        return;
      case 'chainSpark':
        this.boom(p, energy * T.chainBlastFraction, 'chainSpark');
        this.chain(p, energy, h);
        return;
    }
  }

  private boom(p: Vec, energy: number, kind: ExplosionKind, o?: DetonateOptions): void {
    this.host.detonate(p, energy, kind, o);
    if (this.env.kind === 'water' && energy > 0.08) this.ripples.add(p, (kind === 'fizzle' ? 0.4 : 1) * (0.35 + 0.65 * energy));
  }

  private chain(origin: Vec, energy: number, h: FieldHost): void {
    const shapes = h.shapes();
    if (shapes.length === 0) return;
    const points = shapes.map(([b]) => pos(b));
    const order = chainOrder(origin, points, Math.round(T.chainMinTargets + energy * T.chainTargetsPerEnergy));
    const path: Vec[] = [origin];
    let prev = origin;
    for (const i of order) {
      const [body, data] = shapes[i];
      const p = points[i];
      const dist = Math.hypot(p.x - prev.x, p.y - prev.y);
      if (dist > T.chainMaxHop) break;
      const dir = dist > 1e-6 ? { x: (p.x - prev.x) / dist, y: (p.y - prev.y) / dist } : { x: 0, y: -1 };
      const magnitude = energy * T.blast.impulseScale * T.chainImpulseFraction;
      const impulse = { x: dir.x * magnitude, y: dir.y * magnitude };
      body.applyLinearImpulse(Vec2(impulse.x, impulse.y), body.getWorldCenter(), true);
      body.applyAngularImpulse((h.random.nextBool() ? 1 : -1) * 0.3 * energy, true);
      data.hitFlash = 1;
      h.onImpulse(magnitude);
      if (magnitude > data.spec.breakThreshold && canFracture(data.spec)) data.pendingFracture = impulse;
      path.push(p);
      prev = p;
    }
    if (path.length > 1) h.onArc(path, energy);
  }

  /** After the physics step, as the Flame components do. */
  update(dt: number): void {
    this.clock += dt;
    if (this.scheduled.length > 0) {
      const due = this.scheduled.filter((d) => (d.remaining -= dt) <= 0);
      this.scheduled = this.scheduled.filter((d) => !due.includes(d));
      for (const d of due) d.action();
    }
    const shapes = this.host.shapes();
    const force = (b: Body, a: Vec): void => {
      if (a.x === 0 && a.y === 0) return;
      const m = b.getMass();
      b.applyForceToCenter(Vec2(a.x * m, a.y * m), true);
    };
    if (this.wells.length > 0) {
      for (const w of this.wells) {
        w.age += dt;
        if (w.expired) continue;
        for (const [b] of shapes) force(b, w.accelerationAt(pos(b)));
      }
      for (let i = this.wells.length - 1; i >= 0; i--) if (this.wells[i].expired) this.wells.splice(i, 1);
    }
    const wind = windAt(this.env, this.clock);
    if (wind.x !== 0 || wind.y !== 0) for (const [b] of shapes) force(b, wind);
    this.ripples.update(dt);
    for (const r of this.ripples.active) for (const [b] of shapes) force(b, rippleNudge(r, pos(b)));
    const ambient = this.env.ambient;
    if (ambient && this.host.playing) {
      this.ambientCooldown -= dt;
      if (this.ambientCooldown <= 0) {
        this.ambientCooldown = ambient.interval * (0.7 + 0.6 * this.host.random.nextDouble());
        this.arc(ambient.strength, shapes);
      }
    }
  }

  /** Plasma: a random shape and its nearest neighbour jolt apart. */
  private arc(strength: number, shapes: [Body, ShapeData][]): void {
    if (shapes.length < 2) return;
    const r = this.host.random;
    const [a, ad] = shapes[r.nextInt(shapes.length)];
    let best = T.plasmaArcRange;
    let other: [Body, ShapeData] | null = null;
    for (const s of shapes) {
      if (s[0] === a) continue;
      const d = Math.hypot(s[0].getPosition().x - a.getPosition().x, s[0].getPosition().y - a.getPosition().y);
      if (d < best) {
        best = d;
        other = s;
      }
    }
    if (!other) return;
    const [b, bd] = other;
    const d = Math.max(best, 1e-6);
    const dir = { x: (b.getPosition().x - a.getPosition().x) / d, y: (b.getPosition().y - a.getPosition().y) / d };
    a.applyLinearImpulse(Vec2(-dir.x * strength, -dir.y * strength), a.getWorldCenter(), true);
    a.applyAngularImpulse((r.nextBool() ? 1 : -1) * 0.4, true);
    b.applyLinearImpulse(Vec2(dir.x * strength, dir.y * strength), b.getWorldCenter(), true);
    b.applyAngularImpulse((r.nextBool() ? 1 : -1) * 0.4, true);
    ad.hitFlash = bd.hitFlash = 1;
    this.host.onArc([pos(a), pos(b)], 0.5);
  }
}
