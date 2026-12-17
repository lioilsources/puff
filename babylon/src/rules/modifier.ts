// lib/game/sim/modifier.dart: the five blast modifiers and the pure math the physics layer needs.
import { len, scale, sub, vec, type Vec } from './vec';

export type ModifierKind = 'pressure' | 'implosion' | 'magnet' | 'gravityWell' | 'chainSpark';
export const MODIFIER_KINDS: readonly ModifierKind[] = ['pressure', 'implosion', 'magnet', 'gravityWell', 'chainSpark'];

/** explosion_event.dart ExplosionKind. */
export type ExplosionKind = 'pressure' | 'fizzle' | 'implosion' | 'magnet' | 'gravityWell' | 'chainSpark';

export interface ModifierSpec {
  kind: ModifierKind;
  name: string;
  description: string;
  explosionKind: ExplosionKind;
}

export const MODIFIERS: readonly ModifierSpec[] = [
  { kind: 'pressure', name: 'Pressure', description: 'Plain outward blast.', explosionKind: 'pressure' },
  { kind: 'implosion', name: 'Implosion', description: 'Pull everything in, then a small pop.', explosionKind: 'implosion' },
  { kind: 'magnet', name: 'Magnet', description: 'Only metal shapes react, but hard.', explosionKind: 'magnet' },
  { kind: 'gravityWell', name: 'Gravity well', description: 'Leaves a decaying attractor behind.', explosionKind: 'gravityWell' },
  { kind: 'chainSpark', name: 'Chain spark', description: 'Arcs jump between the nearest shapes.', explosionKind: 'chainSpark' },
];

export const modifier = (kind: ModifierKind): ModifierSpec => MODIFIERS.find((m) => m.kind === kind)!;

export interface ImplosionParams {
  pullMultiplier: number;
  popDelay: number;
  popEnergyFraction: number;
}

/** A persistent radial attractor. */
export class GravityWell {
  age = 0;
  readonly position: Vec;

  /** strength: peak acceleration (m/s²) at the centre, decaying linearly with time. */
  constructor(position: Vec, readonly strength: number, readonly radius: number, readonly duration: number) {
    this.position = vec(position.x, position.y);
  }

  get expired(): boolean { return this.age >= this.duration; }

  /** 1 → 0 over the lifetime. */
  get life(): number { return Math.min(1, Math.max(0, 1 - this.age / this.duration)); }

  /** Acceleration on a body at bodyPos; zero outside the radius. */
  accelerationAt(bodyPos: Vec): Vec {
    const d = sub(this.position, bodyPos);
    const dist = len(d);
    if (dist > this.radius || dist < 1e-6) return vec();
    // Strongest near the rim's inner half, softened at the very centre.
    const t = dist / this.radius;
    const falloff = Math.min(1, Math.max(0, Math.sin(t * Math.PI))) * 0.7 + 0.3 * (1 - t);
    // d / dist * k: vector_math scales by 1 / dist, then by k, storing float32 each time.
    return scale(scale(d, 1 / dist), this.strength * this.life * falloff);
  }
}

/** Vector2.distanceToSquared. */
const dist2 = (a: Vec, b: Vec): number => {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return dx * dx + dy * dy;
};

/** Greedy nearest-neighbour chain from origin through up to count points; indices in visiting order. */
export function chainOrder(origin: Vec, points: readonly Vec[], count: number): number[] {
  const remaining = points.map((_, i) => i);
  const order: number[] = [];
  let current = origin;
  while (order.length < count && remaining.length > 0) {
    let best = -1;
    let bestDist = Infinity;
    for (const i of remaining) {
      const d = dist2(points[i], current);
      if (d < bestDist) {
        bestDist = d;
        best = i;
      }
    }
    order.push(best);
    remaining.splice(remaining.indexOf(best), 1);
    current = points[best];
  }
  return order;
}

