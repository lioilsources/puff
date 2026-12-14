// lib/game/sim/achievements.dart: Game Center achievements, on the web only remembered locally.
import type { ModifierKind } from './modifier';
import { MODIFIER_KINDS } from './modifier';
import type { EnvironmentKind } from './tuning';

/** Declaration order of AchievementId; the value is the App Store Connect id and the storage key. */
export const ACHIEVEMENTS = {
  firstRun: 'puff.ach.first_run',
  comboX4: 'puff.ach.combo_x4',
  combo40: 'puff.ach.combo_40',
  perfectRelease: 'puff.ach.perfect_release',
  heat3: 'puff.ach.heat_3',
  overdrive: 'puff.ach.overdrive',
  untouchable: 'puff.ach.untouchable',
  shatter50: 'puff.ach.shatter_50',
  allEnvironments: 'puff.ach.all_environments',
  allModifiers: 'puff.ach.all_modifiers',
  allPalettes: 'puff.ach.all_palettes',
  runs10: 'puff.ach.runs_10',
  runs50: 'puff.ach.runs_50',
  weekly: 'puff.ach.weekly',
} as const;
export type AchievementId = keyof typeof ACHIEVEMENTS;

const ENVIRONMENT_COUNT = 4;

export interface RunRecord {
  environment: EnvironmentKind;
  modifier: ModifierKind;
  palette: string;
  score: number;
  bestCombo: number;
  maxTier: number;
  seconds: number;
  fractures: number;
  /** Releases at full charge that did not overpressure. */
  perfectReleases: number;
  /** Seconds into the run when the core was first hit; null if never. */
  firstCoreHitAt: number | null;
  weekly?: boolean;
}

/** Lifetime progress (sets of names), stored as JSON. */
export interface AchievementProgress {
  runs: number;
  environments: string[];
  modifiers: string[];
  palettes: string[];
  /** Achievement ids (ACHIEVEMENTS values) already unlocked. */
  unlocked: string[];
}

export const emptyProgress = (): AchievementProgress => ({ runs: 0, environments: [], modifiers: [], palettes: [], unlocked: [] });

const addTo = (set: string[], v: string): void => {
  if (!set.includes(v)) set.push(v);
};

export class AchievementRules {
  static readonly PERFECT_CHARGE = 0.95;
  static readonly UNTOUCHABLE_SECONDS = 60;

  constructor(readonly comboStep: number, readonly paletteCount: number) {}

  get comboForX4(): number { return Math.ceil(3 / this.comboStep); }

  static isPerfect(energy: number, overpressured: boolean): boolean {
    return !overpressured && energy >= AchievementRules.PERFECT_CHARGE;
  }

  /** Folds run into progress (in place) and returns the newly unlocked achievements in declaration order. */
  record(run: RunRecord, progress: AchievementProgress): AchievementId[] {
    progress.runs += 1;
    addTo(progress.environments, run.environment);
    addTo(progress.modifiers, run.modifier);
    addTo(progress.palettes, run.palette);
    const u = AchievementRules.UNTOUCHABLE_SECONDS;
    const earned: Record<AchievementId, boolean> = {
      firstRun: true,
      comboX4: run.bestCombo >= this.comboForX4,
      combo40: run.bestCombo >= 40,
      perfectRelease: run.perfectReleases > 0,
      heat3: run.maxTier >= 3,
      overdrive: run.maxTier >= 4,
      untouchable: run.seconds >= u && (run.firstCoreHitAt === null || run.firstCoreHitAt >= u),
      shatter50: run.fractures >= 50,
      allEnvironments: progress.environments.length >= ENVIRONMENT_COUNT,
      allModifiers: progress.modifiers.length >= MODIFIER_KINDS.length,
      allPalettes: progress.palettes.length >= this.paletteCount,
      runs10: progress.runs >= 10,
      runs50: progress.runs >= 50,
      weekly: run.weekly === true,
    };
    const fresh = (Object.keys(ACHIEVEMENTS) as AchievementId[]).filter((a) => earned[a] && !progress.unlocked.includes(ACHIEVEMENTS[a]));
    for (const a of fresh) progress.unlocked.push(ACHIEVEMENTS[a]);
    return fresh;
  }
}
