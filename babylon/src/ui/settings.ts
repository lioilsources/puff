// lib/app/settings.dart on localStorage: player settings and the best score per environment.
// Haptics, weekly bests and achievements come with F3.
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
  reducedFlashes: boolean;
  debugOverlay: boolean;
  /** Palette id in PALETTES (lower case), not the display name. */
  palette: string;
  environment: EnvironmentKind;
  modifier: ModifierKind;
  highScores: Partial<Record<EnvironmentKind, number>>;
}

const KEY = 'puff.settings.v1';

export const DEFAULTS: Settings = {
  quality: 'med',
  sound: true,
  music: true,
  reducedFlashes: false,
  debugOverlay: false,
  palette: 'cyberpunk',
  environment: 'vacuum',
  modifier: 'pressure',
  highScores: {},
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
  return {
    quality: oneOf(o.quality, QUALITIES, DEFAULTS.quality),
    sound: bool(o.sound, DEFAULTS.sound),
    music: bool(o.music, DEFAULTS.music),
    reducedFlashes: bool(o.reducedFlashes, DEFAULTS.reducedFlashes),
    debugOverlay: bool(o.debugOverlay, DEFAULTS.debugOverlay),
    palette: typeof o.palette === 'string' ? o.palette : DEFAULTS.palette,
    environment: oneOf(o.environment, ENVIRONMENTS, DEFAULTS.environment),
    modifier: oneOf(o.modifier, MODIFIER_KINDS, DEFAULTS.modifier),
    highScores: hs,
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
