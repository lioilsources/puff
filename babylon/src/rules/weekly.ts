// lib/game/sim/weekly.dart: one run setup for everybody from Monday 00:00 UTC to the next Monday.
// Everything follows from the date: no server, no new build per week.
import type { ModifierKind } from './modifier';
import { MODIFIER_KINDS } from './modifier';
import type { EnvironmentKind } from './tuning';

const ENVIRONMENT_KINDS: readonly EnvironmentKind[] = ['vacuum', 'air', 'water', 'plasma'];
const DAY_MS = 86_400_000;

export class WeeklyChallenge {
  /** First Monday of the challenge (UTC ms). Before it the mode stays hidden. */
  static readonly LAUNCH = Date.UTC(2026, 10, 23);

  private constructor(readonly week: number) {}

  /** The challenge running at now (ms since epoch), or null before launch; preview shows week 0 early. */
  static at(now: number, preview = false): WeeklyChallenge | null {
    if (now < WeeklyChallenge.LAUNCH) return preview ? new WeeklyChallenge(0) : null;
    return new WeeklyChallenge(Math.trunc(Math.trunc((now - WeeklyChallenge.LAUNCH) / DAY_MS) / 7));
  }

  get start(): number { return WeeklyChallenge.LAUNCH + 7 * this.week * DAY_MS; }
  get end(): number { return this.start + 7 * DAY_MS; }

  /** Stable key for local bests, e.g. `w3`. */
  get id(): string { return `w${this.week}`; }

  /** 32-bit mix of the week number; Math.imul keeps Dart's 64-bit products exact in the low 32 bits. */
  get seed(): number {
    let x = Math.imul(this.week + 1, 0x9e3779b1) >>> 0;
    x = Math.imul((x ^ (x >>> 16)) >>> 0, 0x85ebca6b) >>> 0;
    x = Math.imul((x ^ (x >>> 13)) >>> 0, 0xc2b2ae35) >>> 0;
    return (x ^ (x >>> 16)) & 0x7fffffff;
  }

  /** Cycles through all four, one per week. */
  get environment(): EnvironmentKind { return ENVIRONMENT_KINDS[this.week % ENVIRONMENT_KINDS.length]; }

  /** Steps by 2 through five modifiers: the pairing with the environment repeats after 20 weeks. */
  get modifier(): ModifierKind { return MODIFIER_KINDS[(this.week * 2 + 1) % MODIFIER_KINDS.length]; }

  /** Milliseconds left, never negative. */
  timeLeft(now: number): number { return Math.max(0, this.end - now); }
}
