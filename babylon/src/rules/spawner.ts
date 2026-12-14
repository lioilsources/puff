// lib/game/components/spawner.dart without Flame: when and what to spawn, as plain requests.
// Regular spawns with the heat-scaled size/speed/metal mix, a Kolos now and again once it is hot
// enough, and volleys from one edge from tier III. The random draws follow the Dart order.
import { heatLerp } from './heat';
import type { GameRandom } from './random';
import { ShapeFactory, shapeSpec, type ShapeSpec } from './shapes';
import { tuning as T, type Environment } from './tuning';
import { vec, type Vec } from './vec';

export interface SpawnRequest {
  spec: ShapeSpec;
  position: Vec;
  velocity: Vec;
  angle: number;
  angularVelocity: number;
  /** Kolos only: its pieces crack once more than anything else does. */
  fractureDepth?: number;
}

/** What the spawner needs to know about the run each step. */
export interface SpawnContext {
  heat: number;
  tier: number;
  /** Visible world size in meters. */
  world: Vec;
  /** Live shapes. */
  alive: number;
  env: Environment;
}

export class Spawner {
  private elapsed = 0;
  private cooldown = 0.2;
  private burstLeft = T.spawnInitialBurst;
  /** Seconds until the next Kolos, counted only while it is hot enough. */
  kolosIn = 0;
  private volleyIn = T.volleyInterval / 3;
  private volleyLeft = 0;
  private volleyEdge = 0;
  private volleyGap = 0;
  readonly factory: ShapeFactory;

  constructor(readonly random: GameRandom) {
    this.factory = new ShapeFactory(random, T.breakThreshold, T.metalChance);
  }

  interval(heat: number): number {
    if (heat > 1) return heatLerp(heat, 0, T.spawnIntervalMin, T.spawnIntervalOver);
    const t = Math.min(1, Math.max(0, this.elapsed / T.spawnRampSeconds));
    return T.spawnIntervalStart + (T.spawnIntervalMin - T.spawnIntervalStart) * t;
  }

  /** Advances by dt; returns what to spawn this step (Spawner.update). */
  update(dt: number, c: SpawnContext): SpawnRequest[] {
    // Like Dart, where Flame adds the new bodies on the next tick, c.alive does not count this step's spawns.
    const out: SpawnRequest[] = [];
    const alive = c.alive;
    const push = (r: SpawnRequest | null): void => {
      if (r) out.push(r);
    };
    this.elapsed += dt;
    this.cooldown -= dt;
    if (this.cooldown <= 0) {
      push(alive < T.maxBodies ? this.spawnOne(c.heat, c.world) : null);
      this.cooldown = this.burstLeft > 0 ? 0.35 : this.interval(c.heat);
      if (this.burstLeft > 0) this.burstLeft--;
    }
    const reserve = alive < T.maxBodies - T.heatBodyReserve;
    if (c.heat >= T.kolosFromHeat) {
      this.kolosIn -= dt;
      if (this.kolosIn <= 0 && reserve) {
        push(this.spawnKolos(c.heat, c.world, c.env));
        this.kolosIn = heatLerp(c.heat, T.kolosInterval, T.kolosInterval, T.kolosIntervalOver);
      }
    }
    if (c.tier >= 3) {
      this.volleyIn -= dt;
      if (this.volleyIn <= 0 && reserve) {
        this.volleyLeft = T.volleyMin + this.random.nextInt(T.volleyMax - T.volleyMin + 1);
        this.volleyEdge = this.random.nextInt(4);
        this.volleyGap = 0;
        this.volleyIn = heatLerp(c.heat, T.volleyInterval, T.volleyInterval, T.volleyIntervalOver);
      }
    }
    if (this.volleyLeft > 0) {
      this.volleyGap -= dt;
      if (this.volleyGap <= 0) {
        push(alive < T.maxBodies ? this.spawnOne(c.heat, c.world, this.volleyEdge) : null);
        this.volleyLeft--;
        this.volleyGap = T.volleyGap;
      }
    }
    return out;
  }

  private edgePoint(edge: number, margin: number, world: Vec): Vec {
    const hx = world.x / 2;
    const hy = world.y / 2;
    const t = this.random.nextDouble() * 2 - 1;
    return edge === 0 ? vec(t * hx, -hy - margin) : edge === 1 ? vec(hx + margin, t * hy) : edge === 2 ? vec(t * hx, hy + margin) : vec(-hx - margin, t * hy);
  }

  private towardCenter(p: Vec, jitter: number, speed: number): Vec {
    const angle = Math.atan2(-p.y, -p.x) + (this.random.nextDouble() * 2 - 1) * jitter;
    return vec(Math.cos(angle) * speed, Math.sin(angle) * speed);
  }

  spawnOne(heat: number, world: Vec, edge?: number): SpawnRequest {
    const r = this.random;
    const position = this.edgePoint(edge ?? r.nextInt(4), T.spawnMargin, world);
    const speedMax = heatLerp(heat, T.spawnSpeedMax, T.spawnSpeedMaxHot, T.spawnSpeedMaxOver);
    const speed = T.spawnSpeedMin + r.nextDouble() * (speedMax - T.spawnSpeedMin);
    const spec = this.factory.next(
      heatLerp(heat, T.shapeMinSize, T.shapeMinSizeHot, T.shapeMinSizeOver),
      heatLerp(heat, T.shapeMaxSize, T.shapeMaxSizeHot, T.shapeMaxSizeOver),
      heatLerp(heat, T.metalChance, T.metalChanceHot, T.metalChanceOver),
    );
    return {
      spec,
      position,
      velocity: this.towardCenter(position, T.spawnAngleJitter, speed),
      angle: r.nextDouble() * Math.PI * 2,
      angularVelocity: (r.nextDouble() * 2 - 1) * 1.5,
    };
  }

  /** One huge polygon, slow and far too heavy to push away: it has to be cracked. */
  spawnKolos(heat: number, world: Vec, env: Environment): SpawnRequest {
    const r = this.random;
    const size = T.kolosSizeMin + r.nextDouble() * (heatLerp(heat, T.kolosSizeMax, T.kolosSizeMax, T.kolosSizeOver) - T.kolosSizeMin);
    // As far out as a shape may be without being despawned on arrival.
    const margin = Math.min(size + 0.2, T.despawnMargin - 0.1);
    const position = this.edgePoint(r.nextInt(4), margin, world);
    // A damped body coasts speed / damping meters: it needs a push that carries it well inside.
    const speed = Math.max(T.kolosSpeedMin + r.nextDouble() * (T.kolosSpeedMax - T.kolosSpeedMin), (margin + T.kolosReach) * env.linearDamping);
    const spec = shapeSpec({ kind: 'poly', size, sides: 7 + r.nextInt(2), breakThreshold: T.kolosBreak * env.blastMultiplier });
    return {
      spec,
      position,
      velocity: this.towardCenter(position, T.spawnAngleJitter * 0.3, speed),
      angle: r.nextDouble() * Math.PI * 2,
      angularVelocity: (r.nextDouble() * 2 - 1) * 0.4,
      fractureDepth: T.kolosFractureDepth,
    };
  }
}
