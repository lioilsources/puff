// lib/game/sim/season.dart: palettes offered only for part of the year, plus the optional remote JSON
// (https://olin.now/apps/puff/config.json) that can switch one off, move it or add another.
// rules/ may not import ui/, so a season names its palette and carries colours only for remote palettes;
// ui/ resolves the name against the generated palette.

export const PALETTE_ROLES = ['bg', 'bgAlt', 'primary', 'secondary', 'accent', 'hazard', 'glow'] as const;
export type PaletteRole = (typeof PALETTE_ROLES)[number];
/** ARGB per role, as Dart Color(0xAARRGGBB). */
export type PaletteColors = Record<PaletteRole, number>;

export interface PaletteRef {
  name: string;
  /** Only for palettes defined by the remote config. */
  colors: PaletteColors | null;
}

export interface Season {
  palette: PaletteRef;
  /** Yearly window as [month, day], from inclusive, until exclusive; may wrap over New Year. */
  fromMonthDay: [number, number] | null;
  untilMonthDay: [number, number] | null;
  /** One-off window in UTC ms, used by remote entries. */
  from: number | null;
  until: number | null;
  enabled: boolean;
}

export function seasonActiveAt(s: Season, now: number): boolean {
  if (!s.enabled) return false;
  if (s.from !== null && s.until !== null) return now >= s.from && now < s.until;
  const a = s.fromMonthDay;
  const b = s.untilMonthDay;
  if (a === null || b === null) return false;
  const d = new Date(now);
  const today = (d.getUTCMonth() + 1) * 100 + d.getUTCDate();
  const start = a[0] * 100 + a[1];
  const end = b[0] * 100 + b[1];
  return start <= end ? today >= start && today < end : today >= start || today < end;
}

const HOLIDAY: Season = {
  palette: { name: 'Holiday', colors: null },
  fromMonthDay: [12, 1],
  untilMonthDay: [1, 7],
  from: null,
  until: null,
  enabled: true,
};

export const BUILT_IN_SEASONS: readonly Season[] = [HOLIDAY];

/**
 * DateTime.tryParse for what the remote config uses: a date, optionally with a time after it.
 * Returns the UTC midnight of that calendar date (Dart takes year/month/day and builds DateTime.utc).
 */
function parseDate(v: unknown): number | null {
  const m = /^([+-]?\d{4,6})-?(\d\d)-?(\d\d)(?:[T ].*)?$/.exec(String(v));
  if (!m) return null;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);

function parsePalette(c: Json): PaletteColors | null {
  const out: Partial<PaletteColors> = {};
  for (const role of PALETTE_ROLES) {
    const v = c[role];
    if (typeof v !== 'string') return null;
    const digits = v.startsWith('#') ? v.slice(1) : v;
    if (digits.length !== 6 || !/^[0-9a-fA-F]{6}$/.test(digits)) return null;
    out[role] = (0xff000000 | parseInt(digits, 16)) >>> 0;
  }
  return out as PaletteColors;
}

function parseSeason(entry: unknown): Season | null {
  if (!isObject(entry)) return null;
  const name = entry.name;
  if (typeof name !== 'string' || name === '') return null;
  const from = parseDate(entry.from);
  const until = parseDate(entry.until);
  const enabled = entry.enabled !== false;
  const builtIn = BUILT_IN_SEASONS.find((s) => s.palette.name === name);
  let palette: PaletteRef | null = builtIn?.palette ?? null;
  if (isObject(entry.colors)) {
    const colors = parsePalette(entry.colors);
    if (colors !== null) palette = { name, colors };
  }
  if (palette === null) return null;
  if (from !== null && until !== null) {
    return { palette, fromMonthDay: null, untilMonthDay: null, from, until, enabled };
  }
  if (!builtIn) return null;
  return { palette, fromMonthDay: builtIn.fromMonthDay, untilMonthDay: builtIn.untilMonthDay, from: null, until: null, enabled };
}

export class RemoteConfig {
  static readonly URL = 'https://olin.now/apps/puff/config.json';
  static readonly EMPTY = new RemoteConfig();

  /** weekly false hides the weekly challenge. */
  constructor(readonly weekly = true, readonly seasons: readonly Season[] = []) {}

  /** Never throws: anything malformed is skipped. */
  static parse(body: string): RemoteConfig {
    try {
      const json: unknown = JSON.parse(body);
      if (!isObject(json)) return RemoteConfig.EMPTY;
      const list = json.seasons;
      if (list !== undefined && list !== null && !Array.isArray(list)) return RemoteConfig.EMPTY; // Dart `as List?` throws
      const seasons = (list ?? []).map(parseSeason).filter((s): s is Season => s !== null);
      return new RemoteConfig(json.weekly !== false, seasons);
    } catch {
      return RemoteConfig.EMPTY;
    }
  }

  /** Built-in seasons with remote changes applied, then remote-only seasons. */
  get effectiveSeasons(): Season[] {
    const byName = new Map<string, Season>();
    for (const s of this.seasons) byName.set(s.palette.name, s);
    const out: Season[] = [];
    for (const s of BUILT_IN_SEASONS) {
      const r = byName.get(s.palette.name);
      byName.delete(s.palette.name);
      out.push(r ?? s);
    }
    return [...out, ...byName.values()];
  }

  /** Palettes in season at now. */
  palettesAt(now: number): PaletteRef[] {
    return this.effectiveSeasons.filter((s) => seasonActiveAt(s, now)).map((s) => s.palette);
  }
}
