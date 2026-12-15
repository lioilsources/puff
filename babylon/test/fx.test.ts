// F2 part 2 without a Dart golden: Kolos and volleys (the Dart Spawner is a Flame component, see
// PORT.md deviation 12) and the cosmetic FX state (shake, shockwaves, particles).
import { describe, expect, it } from 'vitest';
import { Arcs, Particles, PostState, ScreenShake, Shockwave } from '../src/rules/fx';
import { gameRandom } from '../src/rules/random';
import { Spawner, type SpawnContext } from '../src/rules/spawner';
import { environment, tuning as T } from '../src/rules/tuning';

const world = { x: T.worldWidth, y: T.worldWidth * 2 };
const ctx = (o: Partial<SpawnContext> = {}): SpawnContext => ({ heat: 0, tier: 0, world, alive: 0, env: environment('air'), ...o });

/** Runs the spawner for `seconds` at 60 Hz and returns everything it asked for. */
function run(s: Spawner, seconds: number, c: SpawnContext) {
  const out = [];
  for (let i = 0; i < Math.round(seconds * 60); i++) out.push(...s.update(1 / 60, c));
  return out;
}

describe('spawner: Kolos', () => {
  it('none while cold', () => {
    const kolos = run(new Spawner(gameRandom(1)), 60, ctx({ heat: T.kolosFromHeat - 0.01 })).filter((r) => r.fractureDepth !== undefined);
    expect(kolos).toHaveLength(0);
  });

  it('one right away once hot, then every kolosInterval', () => {
    const env = environment('water');
    const kolos = run(new Spawner(gameRandom(2)), T.kolosInterval * 2 + 1, ctx({ heat: T.kolosFromHeat, env })).filter((r) => r.fractureDepth !== undefined);
    expect(kolos).toHaveLength(3);
    for (const k of kolos) {
      expect(k.spec.kind).toBe('poly');
      expect([7, 8]).toContain(k.spec.sides);
      expect(k.spec.size).toBeGreaterThanOrEqual(T.kolosSizeMin);
      expect(k.spec.size).toBeLessThanOrEqual(T.kolosSizeMax);
      expect(k.spec.breakThreshold).toBeCloseTo(T.kolosBreak * env.blastMultiplier);
      expect(k.fractureDepth).toBe(T.kolosFractureDepth);
      // Heads inward fast enough to coast well inside despite the damping.
      const v = Math.hypot(k.velocity.x, k.velocity.y);
      expect(v).toBeGreaterThanOrEqual((Math.min(k.spec.size + 0.2, T.despawnMargin - 0.1) + T.kolosReach) * env.linearDamping - 1e-6);
      expect(k.velocity.x * k.position.x + k.velocity.y * k.position.y).toBeLessThan(0);
    }
  });

  it('waits for room under maxBodies', () => {
    const c = ctx({ heat: 1, alive: T.maxBodies - T.heatBodyReserve });
    expect(run(new Spawner(gameRandom(3)), 5, c).filter((r) => r.fractureDepth !== undefined)).toHaveLength(0);
  });
});

describe('spawner: volleys', () => {
  it('from tier III: volleyMin..volleyMax shapes from one edge', () => {
    const s = new Spawner(gameRandom(4));
    const c = ctx({ heat: 1, tier: 3 });
    // Skip the regular stream: compare against a twin that never volleys.
    const all = run(s, T.volleyInterval / 3 + 1, c);
    const plain = run(new Spawner(gameRandom(4)), T.volleyInterval / 3 + 1, { ...c, tier: 2 });
    const extra = all.length - plain.length - all.filter((r) => r.fractureDepth !== undefined).length + plain.filter((r) => r.fractureDepth !== undefined).length;
    expect(extra).toBeGreaterThanOrEqual(T.volleyMin);
    expect(extra).toBeLessThanOrEqual(T.volleyMax);
  });

  it('none below tier III', () => {
    const a = run(new Spawner(gameRandom(5)), 30, ctx({ heat: 0.4, tier: 1 }));
    const b = run(new Spawner(gameRandom(5)), 30, ctx({ heat: 0.4, tier: 2 }));
    expect(a).toEqual(b);
  });

  it('same seed, same spawns', () => {
    const c = ctx({ heat: 1.2, tier: 3 });
    expect(run(new Spawner(gameRandom(6)), 40, c)).toEqual(run(new Spawner(gameRandom(6)), 40, c));
  });
});

describe('fx state', () => {
  it('shake decays to rest and clamps trauma', () => {
    const s = new ScreenShake(() => 0.5);
    s.addTrauma(5);
    expect(s.trauma).toBe(1);
    s.update(0.1);
    expect(Math.hypot(s.offset.x, s.offset.y)).toBeGreaterThan(0);
    s.update(1);
    expect(s.trauma).toBe(0);
    expect(s.offset).toEqual({ x: 0, y: 0 });
    s.addZoomPulse(0.5);
    expect(s.zoom).toBeCloseTo(0.8);
  });

  it('shockwave grows, fades and ends; at most four live', () => {
    const w = new Shockwave({ x: 0, y: 0 }, 1);
    w.t = w.duration / 2;
    expect(w.radius).toBeGreaterThan(0);
    expect(w.strength).toBeGreaterThan(0);
    w.t = w.duration;
    expect(w.finished).toBe(true);
    expect(w.strength).toBe(0);
    const p = new PostState();
    for (let i = 0; i < 6; i++) p.addShockwave({ x: i, y: 0 }, 0.5);
    expect(p.shockwaves.map((s) => s.position.x)).toEqual([2, 3, 4, 5]);
    p.addFlash(0.4, 'hazard');
    p.addFlash(0.2, 'glow');
    expect(p.flashRole).toBe('hazard');
    p.update(1);
    expect(p.flash).toBe(0);
  });

  it('particles: density scales counts, capacity recycles, life ends them', () => {
    const p = new Particles(() => 0.5, 100);
    p.emit({ x: 0, y: 0 }, { count: 40 });
    expect(p.count).toBe(40);
    p.density = 0.5;
    p.emit({ x: 0, y: 0 }, { count: 40 });
    expect(p.count).toBe(60);
    p.density = 1;
    p.emit({ x: 0, y: 0 }, { count: 200 });
    expect(p.count).toBe(100);
    p.update(5, 0);
    expect(p.count).toBe(0);
  });

  it('arcs expire', () => {
    const a = new Arcs();
    a.add([{ x: 0, y: 0 }, { x: 1, y: 0 }], 0.5);
    a.update(0.1);
    expect(a.list).toHaveLength(1);
    a.update(0.5);
    expect(a.list).toHaveLength(0);
  });
});
