// lib/game/input/demo_driver.dart (?demo): scripted touches for videos and soak tests. Lingers on
// the menu, then plays; after a game over it starts again. Uses the same entry points as the pointer.
import type { GameRandom } from '../rules/random';
import type { Vec } from '../rules/vec';

export type Phase = 'menu' | 'playing' | 'paused' | 'over';

export interface DemoHost {
  readonly phase: Phase;
  /** Visible world size in metres. */
  readonly world: Vec;
  start(): void;
  down(p: Vec): void;
  move(p: Vec): void;
  up(): void;
}

export class DemoDriver {
  private timer = 1.2;
  private holding = false;
  private holdLeft = 0;
  private menuDelay = 4;
  private pos: Vec = { x: 0, y: 0 };
  private drift: Vec = { x: 0, y: 0 };

  constructor(private readonly host: DemoHost, private readonly random: GameRandom) {}

  update(dt: number): void {
    const h = this.host;
    if (h.phase === 'menu' || h.phase === 'over') {
      this.holding = false;
      this.timer = 1;
      this.menuDelay -= dt;
      if (this.menuDelay <= 0) {
        this.menuDelay = 3;
        h.start();
      }
      return;
    }
    if (h.phase !== 'playing') {
      this.holding = false;
      this.timer = 1;
      return;
    }
    this.timer -= dt;
    if (this.holding) {
      this.holdLeft -= dt;
      this.pos = { x: this.pos.x + this.drift.x * dt, y: this.pos.y + this.drift.y * dt };
      h.move(this.pos);
      if (this.holdLeft <= 0) {
        this.holding = false;
        h.up();
        this.timer = 0.6 + this.random.nextDouble() * 1.2;
      }
      return;
    }
    if (this.timer <= 0) {
      const r = this.random;
      // Same screen fractions as the Dart driver; its ±30 px/s drift is about 7 % of the width.
      this.pos = { x: (r.nextDouble() * 0.6 - 0.3) * h.world.x, y: (r.nextDouble() * 0.5 - 0.25) * h.world.y };
      this.drift = { x: (r.nextDouble() - 0.5) * 0.15 * h.world.x, y: (r.nextDouble() - 0.5) * 0.15 * h.world.x };
      this.holdLeft = 0.6 + r.nextDouble() * 2.2;
      this.holding = true;
      h.down(this.pos);
    }
  }
}
