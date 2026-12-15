// lib/game/input/demo_driver.dart (?demo): scripted touches for videos and soak tests. Lingers on the menu,
// then plays; after a game over it starts again. Uses the same entry points as the pointer.
// ?demo=<id> plays one feature of the PORT.md table (one row = one video): the script decides where to
// press, how long to hold and what to switch while it runs. Unknown ids play the plain driver.
import type { GameRandom } from '../rules/random';
import { tuning as T } from '../rules/tuning';
import type { Vec } from '../rules/vec';

export type Phase = 'menu' | 'playing' | 'paused' | 'over';

export interface DemoHost {
  readonly phase: Phase;
  /** Visible world size in metres. */
  readonly world: Vec;
  start(): void;
  /** Starts this week's challenge; false when there is none. */
  startWeekly(): boolean;
  down(p: Vec): void;
  move(p: Vec): void;
  up(): void;
  /** Positions of the live shapes. */
  shapes(): Vec[];
  /** Jump the run clock ahead (heat). */
  skip(seconds: number): void;
  /** Feature switches for the cycling scripts. */
  nextModifier(): void;
  nextEnvironment(): void;
  nextPalette(): void;
}

type Aim = 'random' | 'cluster' | 'center';

export interface DemoScript {
  /** Seconds the menu stays up before a run (also between runs). */
  menu: number;
  aim: Aim;
  /** Hold time range in seconds. */
  hold: [number, number];
  /** Pause between releases in seconds. */
  gap: [number, number];
  /** Drift while holding, as a fraction of the world width per second. */
  drift: number;
  /** Drag the cloud in a circle of this radius (fraction of the width). */
  circle?: number;
  /** Keep the cloud on the shapes while holding. */
  follow?: boolean;
  /** No touches at all: the shapes reach the core. */
  idle?: boolean;
  weekly?: boolean;
  /** Seconds skipped at the start of a run. */
  heatSkip?: number;
  /** Switch something every n seconds of play. */
  every?: { seconds: number; action: 'nextModifier' | 'nextEnvironment' | 'nextPalette' };
}

const BASE: DemoScript = { menu: 4, aim: 'random', hold: [0.6, 2.8], gap: [0.6, 1.8], drift: 0.15 };
/** A release just short of overpressure: energy ≥ 0.95 (AchievementRules.isPerfect). */
const FULL: [number, number] = [T.tOverpressure - 0.45, T.tOverpressure - 0.25];

export const DEMO_SCRIPTS: Record<string, Partial<DemoScript>> = {
  hold: { aim: 'center', hold: [2.2, 2.6], gap: [1.2, 1.6], drift: 0 },
  release: { aim: 'cluster', hold: [1.0, 1.6], gap: [0.8, 1.2], drift: 0 },
  drag: { aim: 'center', hold: [2.0, 2.4], gap: [1.0, 1.4], drift: 0, circle: 0.22 },
  overpressure: { aim: 'center', hold: [T.tOverpressure + 0.6, T.tOverpressure + 0.8], gap: [1.4, 1.8], drift: 0 },
  drain: { aim: 'cluster', hold: [1.8, 2.4], gap: [1.0, 1.4], drift: 0, follow: true },
  fracture: { aim: 'cluster', hold: FULL, gap: [0.8, 1.2], drift: 0 },
  combo: { aim: 'cluster', hold: [0.5, 0.8], gap: [0.3, 0.5], drift: 0 },
  core: { menu: 2, idle: true },
  heat: { heatSkip: 150, aim: 'cluster' },
  modifiers: { aim: 'cluster', every: { seconds: 8, action: 'nextModifier' } },
  environments: { aim: 'cluster', every: { seconds: 10, action: 'nextEnvironment' } },
  palettes: { every: { seconds: 5, action: 'nextPalette' } },
  weekly: { weekly: true },
  'web-play': { menu: 2 },
};

export const demoScript = (id: string | null): DemoScript => ({ ...BASE, ...(id ? DEMO_SCRIPTS[id] : undefined) });

export class DemoDriver {
  private timer = 1.2;
  private holding = false;
  private holdLeft = 0;
  private holdTime = 0;
  private menuDelay: number;
  private pos: Vec = { x: 0, y: 0 };
  private anchor: Vec = { x: 0, y: 0 };
  private drift: Vec = { x: 0, y: 0 };
  private everyLeft = 0;
  private wasPlaying = false;

  constructor(private readonly host: DemoHost, private readonly random: GameRandom, private readonly script: DemoScript = BASE) {
    this.menuDelay = script.menu;
  }

  private range([a, b]: [number, number]): number {
    return a + this.random.nextDouble() * (b - a);
  }

  /** Where to press: the densest spot among the shapes, the centre or anywhere. */
  private target(): Vec {
    const h = this.host;
    const r = this.random;
    // Same screen fractions as the Dart driver.
    const anywhere = { x: (r.nextDouble() * 0.6 - 0.3) * h.world.x, y: (r.nextDouble() * 0.5 - 0.25) * h.world.y };
    if (this.script.aim === 'center') return { x: (r.nextDouble() - 0.5) * 0.1 * h.world.x, y: -0.18 * h.world.y };
    if (this.script.aim === 'random') return anywhere;
    const shapes = h.shapes().filter((p) => Math.abs(p.x) < h.world.x * 0.45 && Math.abs(p.y) < h.world.y * 0.45);
    if (shapes.length === 0) return anywhere;
    let best = shapes[0];
    let most = -1;
    for (const p of shapes) {
      const n = shapes.filter((q) => Math.hypot(q.x - p.x, q.y - p.y) < 1.6).length;
      if (n > most) {
        most = n;
        best = p;
      }
    }
    return best;
  }

  update(dt: number): void {
    const h = this.host;
    const s = this.script;
    if (h.phase === 'menu' || h.phase === 'over') {
      this.holding = false;
      this.wasPlaying = false;
      this.timer = 1;
      this.menuDelay -= dt;
      if (this.menuDelay <= 0) {
        this.menuDelay = Math.min(3, s.menu);
        if (!(s.weekly && h.startWeekly())) h.start();
      }
      return;
    }
    if (h.phase !== 'playing') {
      this.holding = false;
      this.timer = 1;
      return;
    }
    if (!this.wasPlaying) {
      this.wasPlaying = true;
      this.everyLeft = s.every?.seconds ?? 0;
      if (s.heatSkip) h.skip(s.heatSkip);
    }
    if (s.every) {
      this.everyLeft -= dt;
      if (this.everyLeft <= 0) {
        this.everyLeft = s.every.seconds;
        if (this.holding) {
          this.holding = false;
          h.up();
        }
        h[s.every.action]();
        if (h.phase !== 'playing') return;
      }
    }
    if (s.idle) return;
    this.timer -= dt;
    if (this.holding) {
      this.holdLeft -= dt;
      this.holdTime += dt;
      if (s.circle) {
        const r = s.circle * h.world.x;
        const a = this.holdTime * 2.4;
        this.pos = { x: this.anchor.x + Math.cos(a) * r - r, y: this.anchor.y + Math.sin(a) * r };
      } else if (s.follow) {
        const t = this.target();
        const k = 1 - Math.exp(-dt * 2);
        this.pos = { x: this.pos.x + (t.x - this.pos.x) * k, y: this.pos.y + (t.y - this.pos.y) * k };
      } else this.pos = { x: this.pos.x + this.drift.x * dt, y: this.pos.y + this.drift.y * dt };
      h.move(this.pos);
      if (this.holdLeft <= 0) {
        this.holding = false;
        h.up();
        this.timer = this.range(s.gap);
      }
      return;
    }
    if (this.timer <= 0) {
      const r = this.random;
      this.pos = this.target();
      this.anchor = this.pos;
      this.drift = { x: (r.nextDouble() - 0.5) * s.drift * h.world.x, y: (r.nextDouble() - 0.5) * s.drift * h.world.x };
      this.holdLeft = this.range(s.hold);
      this.holdTime = 0;
      this.holding = true;
      h.down(this.pos);
    }
  }
}
