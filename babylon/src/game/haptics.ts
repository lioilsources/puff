// lib/game/fx/haptics.dart on navigator.vibrate (Android browsers; iOS Safari has none, the setting is
// then hidden). HapticFeedback's light/medium/heavy impacts become short pulses of growing length.
import type { ExplosionKind } from '../rules/modifier';
import { tuning as T } from '../rules/tuning';

const PULSE = { selection: 6, light: 10, medium: 20, heavy: 35 } as const;

export const hapticsSupported = (): boolean => typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';

export class Haptics {
  enabled = true;
  private fractureCooldown = 0;

  private pulse(ms: number): void {
    if (!this.enabled || !hapticsSupported()) return;
    try {
      navigator.vibrate(ms);
    } catch {
      // blocked without a user gesture: nothing to do
    }
  }

  update(dt: number): void {
    if (this.fractureCooldown > 0) this.fractureCooldown -= dt;
  }

  onExplosion(kind: ExplosionKind, energy: number, heat: number): void {
    if (kind === 'fizzle') return this.pulse(PULSE.selection);
    if (energy < 0.3) this.pulse(PULSE.light);
    else if (energy < 0.7 - T.fxThresholdDrop * Math.min(1, Math.max(0, heat))) this.pulse(PULSE.medium);
    else this.pulse(PULSE.heavy);
  }

  onFracture(): void {
    if (!this.enabled || this.fractureCooldown > 0) return;
    this.fractureCooldown = 0.08;
    this.pulse(PULSE.light);
  }

  onCoreHit(): void {
    this.pulse(PULSE.heavy);
  }
}
