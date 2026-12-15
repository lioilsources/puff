// lib/app/settings.dart on localStorage: player settings, the best score per environment, the best of
// the current weekly challenge and the achievement progress.
import { emptyProgress, type AchievementProgress } from '../rules/achievements';
import type { ModifierKind } from '../rules/modifier';
import { MODIFIER_KINDS } from '../rules/modifier';
import type { EnvironmentKind } from '../rules/tuning';

export type Quality = 'low' | 'med' | 'high';
export const QUALITIES: readonly Quality[] = ['low', 'med', 'high'];
export const ENVIRONMENTS: readonly EnvironmentKind[] = ['vacuum', 'air', 'water', 'plasma'];

export interface Settings {
  quality: Quality;
  sound: boolean;
  music: boolean;
  haptics: boolean;
  reducedFlashes: boolean;
  debugOverlay: boolean;
  /** Palette id in PALETTES (lower case), not the display name. */
  palette: string;
  environment: EnvironmentKind;
  modifier: ModifierKind;
  highScores: Partial<Record<EnvironmentKind, number>>;
  /** Best of one weekly challenge; like the app, only the latest week is kept. */
  weeklyBest: { id: string; score: number } | null;
}

const KEY = 'puff.settings.v1';

export const DEFAULTS: Settings = {
  quality: 'med',
  sound: true,
  music: true,
  haptics: true,
  reducedFlashes: false,
  debugOverlay: false,
  palette: 'cyberpunk',
  environment: 'vacuum',
  modifier: 'pressure',
  highScores: {},
  weeklyBest: null,
};

const oneOf = <T>(v: unknown, values: readonly T[], fallback: T): T => (values.includes(v as T) ? (v as T) : fallback);
const bool = (v: unknown, fallback: boolean): boolean => (typeof v === 'boolean' ? v : fallback);

/** Unknown or broken values fall back to the defaults, as byNameOr does in Dart. */
export function parseSettings(raw: string | null): Settings {
  let o: Record<string, unknown> = {};
  try {
    const v: unknown = raw === null ? {} : JSON.parse(raw);
    if (v && typeof v === 'object') o = v as Record<string, unknown>;
  } catch {
    // keep defaults
  }
  const hs: Settings['highScores'] = {};
  const rawHs = (o.highScores ?? {}) as Record<string, unknown>;
  for (const e of ENVIRONMENTS) if (typeof rawHs[e] === 'number' && Number.isFinite(rawHs[e])) hs[e] = rawHs[e];
  const wb = o.weeklyBest as Record<string, unknown> | null | undefined;
  const weeklyBest = wb && typeof wb.id === 'string' && typeof wb.score === 'number' && Number.isFinite(wb.score) ? { id: wb.id, score: wb.score } : null;
  return {
    quality: oneOf(o.quality, QUALITIES, DEFAULTS.quality),
    sound: bool(o.sound, DEFAULTS.sound),
    music: bool(o.music, DEFAULTS.music),
    haptics: bool(o.haptics, DEFAULTS.haptics),
    reducedFlashes: bool(o.reducedFlashes, DEFAULTS.reducedFlashes),
    debugOverlay: bool(o.debugOverlay, DEFAULTS.debugOverlay),
    palette: typeof o.palette === 'string' ? o.palette : DEFAULTS.palette,
    environment: oneOf(o.environment, ENVIRONMENTS, DEFAULTS.environment),
    modifier: oneOf(o.modifier, MODIFIER_KINDS, DEFAULTS.modifier),
    highScores: hs,
    weeklyBest,
  };
}

/** Private mode or a full quota must not stop the game; settings then last for the session. */
export function loadSettings(): Settings {
  try {
    return parseSettings(localStorage.getItem(KEY));
  } catch {
    return parseSettings(null);
  }
}

export function saveSettings(s: Settings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    // see loadSettings
  }
}

/** Returns true when score is a new best for env (and records it). */
export function submitScore(s: Settings, env: EnvironmentKind, score: number): boolean {
  if (score <= (s.highScores[env] ?? 0)) return false;
  s.highScores[env] = score;
  saveSettings(s);
  return true;
}

export const weeklyBestFor = (s: Settings, id: string): number => (s.weeklyBest?.id === id ? s.weeklyBest.score : 0);

/** PuffSettings.submitWeekly: true when score beats this week's best (and records it). */
export function submitWeekly(s: Settings, id: string, score: number): boolean {
  if (score <= weeklyBestFor(s, id)) return false;
  s.weeklyBest = { id, score };
  saveSettings(s);
  return true;
}

const PROGRESS_SLOT = 'puff.achievements.v1';
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

/** Achievement progress; anything broken starts from zero rather than stopping the game. */
export function parseProgress(raw: string | null): AchievementProgress {
  try {
    const o: unknown = raw === null ? null : JSON.parse(raw);
    if (!o || typeof o !== 'object') return emptyProgress();
    const r = o as Record<string, unknown>;
    return {
      runs: typeof r.runs === 'number' && Number.isFinite(r.runs) ? Math.max(0, Math.trunc(r.runs)) : 0,
      environments: strings(r.environments),
      modifiers: strings(r.modifiers),
      palettes: strings(r.palettes),
      unlocked: strings(r.unlocked),
    };
  } catch {
    return emptyProgress();
  }
}

export function loadProgress(): AchievementProgress {
  try {
    return parseProgress(localStorage.getItem(PROGRESS_SLOT));
  } catch {
    return emptyProgress();
  }
}

export function saveProgress(p: AchievementProgress): void {
  try {
    localStorage.setItem(PROGRESS_SLOT, JSON.stringify(p));
  } catch {
    // see loadSettings
  }
}
