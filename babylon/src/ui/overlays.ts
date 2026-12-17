// lib/app/overlays.dart as DOM: main menu (with the weekly challenge), pause, game over (with sharing and
// the achievements the run unlocked), settings and the achievement list. The game hands in callbacks and
// plain numbers; nothing here touches Babylon or the physics.
import { ACHIEVEMENTS, type AchievementId, type AchievementProgress } from '../rules/achievements';
import { MODIFIER_KINDS, type ModifierKind } from '../rules/modifier';
import { BUILT_IN_SEASONS, RemoteConfig } from '../rules/season';
import type { EnvironmentKind } from '../rules/tuning';
import type { WeeklyChallenge } from '../rules/weekly';
import { PALETTES } from './generated/palette';
import type { MessageKey } from './generated/l10n';
import { STORES } from './hud';
import { t } from './l10n';
import { ENVIRONMENTS, QUALITIES, saveSettings, weeklyBestFor, type Quality, type Settings } from './settings';

export type PaletteId = keyof typeof PALETTES;

let remote: RemoteConfig = RemoteConfig.EMPTY;
/** The remote config (ui/remote.ts) can switch a season off, move it or add one. */
export const setRemoteConfig = (c: RemoteConfig): void => {
  remote = c;
};

/**
 * Palette.available: the built-ins plus whatever season is on now. Seasons the remote config defines with
 * their own colours are not offered on the web (PORT.md, Odchylky 14).
 */
export function availablePalettes(now = Date.now(), config: RemoteConfig = remote): PaletteId[] {
  const seasonal = new Set([...BUILT_IN_SEASONS, ...config.effectiveSeasons].map((s) => s.palette.name));
  const active = new Set(config.palettesAt(now).map((p) => p.name));
  return (Object.keys(PALETTES) as PaletteId[]).filter((id) => !seasonal.has(PALETTES[id].name) || active.has(PALETTES[id].name));
}

/** Palette.byName: out of season falls back to cyberpunk. */
export const paletteOrDefault = (id: string): PaletteId => (availablePalettes() as string[]).includes(id) ? (id as PaletteId) : 'cyberpunk';

const css = (argb: number): string => `#${(argb & 0xffffff).toString(16).padStart(6, '0')}`;

/** theme.dart: the palette as CSS variables for the HUD and the overlays. */
export function applyTheme(id: PaletteId): void {
  const p = PALETTES[id];
  const s = document.documentElement.style;
  for (const role of ['bg', 'bgAlt', 'primary', 'secondary', 'accent', 'hazard', 'glow'] as const) s.setProperty(`--${role}`, css(p[role]));
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', css(p.bg));
}

const ENV_KEY: Record<EnvironmentKind, MessageKey> = { vacuum: 'envVacuum', air: 'envAir', water: 'envWater', plasma: 'envPlasma' };
const MOD_KEY: Record<ModifierKind, MessageKey> = {
  pressure: 'modPressure', implosion: 'modImplosion', magnet: 'modMagnet', gravityWell: 'modGravityWell', chainSpark: 'modChainSpark',
};
const PALETTE_KEY: Record<PaletteId, MessageKey> = {
  cyberpunk: 'paletteCyberpunk', vaporwave: 'paletteVaporwave', acid: 'paletteAcid', mono: 'paletteMono',
  ember: 'paletteEmber', arctic: 'paletteArctic', holiday: 'paletteHoliday',
};
const QUALITY_KEY: Record<Quality, MessageKey> = { low: 'qualityLow', med: 'qualityMed', high: 'qualityHigh' };
const cap = (id: string): string => id[0].toUpperCase() + id.slice(1);
export const achievementTitle = (a: AchievementId): string => t(`ach${cap(a)}` as MessageKey);
export const achievementDescription = (a: AchievementId): string => t(`ach${cap(a)}Desc` as MessageKey);
const DAY_MS = 86_400_000;

export const environmentName = (e: EnvironmentKind): string => t(ENV_KEY[e]);
export const modifierName = (m: ModifierKind): string => t(MOD_KEY[m]);

export interface OverlayActions {
  play(): void;
  /** Start this week's challenge run. */
  weekly(week: WeeklyChallenge): void;
  resume(): void;
  restart(): void;
  menu(): void;
  /** Something in the settings changed (already saved); the game applies what it uses. */
  settingsChanged(s: Settings): void;
  /** UI click sound. */
  click(): void;
  nextTrack(): void;
  share(r: RunSummary): void;
}

/** What the overlays read from the game when they render. */
export interface OverlayInfo {
  weekly(): WeeklyChallenge | null;
  /** Title of the music track playing now, empty if none. */
  nowPlaying(): string;
  hapticsSupported: boolean;
  progress(): AchievementProgress;
}

export interface RunSummary {
  score: number;
  isBest: boolean;
  best: number;
  bestCombo: number;
  displaced: number;
  broken: number;
  environment: EnvironmentKind;
  modifier: ModifierKind;
  seconds: number;
  /** Week id when this was the weekly challenge. */
  weekly: string | null;
  /** Achievements this run unlocked, in declaration order. */
  unlocked: AchievementId[];
}

type El = HTMLElement;

function el(tag: string, cls: string, text?: string): El {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

let click = (): void => undefined;

function button(label: string, onTap: () => void, primary = false, id?: string): El {
  const b = el('button', primary ? 'neon primary' : 'neon', label);
  if (id) b.id = id;
  b.addEventListener('click', (e) => {
    e.stopPropagation();
    click();
    onTap();
  });
  return b;
}

function picker<T extends string>(title: string, values: readonly T[], selected: T, label: (v: T) => string, onSelect: (v: T) => void, id: string): El {
  const box = el('div', 'picker');
  box.id = id;
  box.append(el('div', 'picker-title', title));
  const row = el('div', 'picker-row');
  for (const v of values) {
    const b = el('button', v === selected ? 'chip on' : 'chip', label(v));
    b.dataset.value = v;
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      click();
      onSelect(v);
    });
    row.append(b);
  }
  box.append(row);
  return box;
}

function toggle(label: string, value: boolean, onChange: (v: boolean) => void, id: string): El {
  const b = el('button', value ? 'toggle on' : 'toggle', `${label} · ${t(value ? 'on' : 'off')}`);
  b.id = id;
  b.addEventListener('click', (e) => {
    e.stopPropagation();
    click();
    onChange(!value);
  });
  return b;
}

export type Screen = 'none' | 'menu' | 'pause' | 'over';

export class Overlays {
  private readonly root: El;
  private screen: Screen = 'none';
  private sub: 'settings' | 'achievements' | null = null;
  private summary: RunSummary | null = null;

  constructor(private readonly s: Settings, private readonly actions: OverlayActions, private readonly info: OverlayInfo) {
    click = () => actions.click();
    this.root = el('div', 'overlay');
    this.root.id = 'overlay';
    this.root.hidden = true;
    document.body.append(this.root);
  }

  get current(): Screen {
    return this.screen;
  }

  show(screen: Screen, summary: RunSummary | null = null): void {
    this.screen = screen;
    this.sub = null;
    if (summary) this.summary = summary;
    this.render();
  }

  /** Re-render the current screen (the remote config changed what it offers). */
  refresh(): void {
    this.render();
  }

  /** The menu's `♪ title` line, updated in place when a track starts. */
  nowPlaying(): void {
    const line = this.root.querySelector('#now-playing');
    const track = this.info.nowPlaying();
    if (line) line.textContent = track === '' ? '' : `♪ ${track.toLowerCase()}`;
  }

  private change(edit: (s: Settings) => void): void {
    edit(this.s);
    saveSettings(this.s);
    this.actions.settingsChanged(this.s);
    this.render();
  }

  private render(): void {
    this.root.replaceChildren();
    const visible = this.screen !== 'none';
    this.root.hidden = !visible;
    if (!visible) return;
    this.root.dataset.screen = this.sub ?? this.screen;
    this.root.classList.toggle('light', this.screen === 'menu' && this.sub === null);
    const col = el('div', 'col');
    if (this.sub === 'settings') this.renderSettings(col);
    else if (this.sub === 'achievements') this.renderAchievements(col);
    else if (this.screen === 'menu') this.renderMenu(col);
    else if (this.screen === 'pause') this.renderPause(col);
    else this.renderOver(col);
    this.root.append(col);
  }

  private renderMenu(col: El): void {
    const s = this.s;
    col.append(el('div', 'title', 'PUFF'), el('div', 'tagline', t('tagline')));
    col.append(button(t('play'), () => this.actions.play(), true, 'play'));
    col.append(el('div', 'note', t('bestScore', { score: s.highScores[s.environment] ?? 0 })));
    const week = this.info.weekly();
    if (week) {
      const box = el('div', 'weekly');
      box.id = 'weekly';
      box.append(button(t('weekly'), () => this.actions.weekly(week), false, 'play-weekly'));
      const days = Math.floor(week.timeLeft(Date.now()) / DAY_MS);
      box.append(el('div', 'note dim', `${environmentName(week.environment)} · ${modifierName(week.modifier)} · ${t('weeklyDaysLeft', { days })}`));
      const best = weeklyBestFor(s, week.id);
      if (best > 0) box.append(el('div', 'note', t('weeklyBest', { score: best })));
      col.append(box);
    }
    col.append(picker(t('environmentTitle'), ENVIRONMENTS, s.environment, environmentName, (e) => this.change((x) => (x.environment = e)), 'pick-env'));
    col.append(picker(t('modifierTitle'), MODIFIER_KINDS, s.modifier, modifierName, (m) => this.change((x) => (x.modifier = m)), 'pick-mod'));
    const pal = picker(t('paletteTitle'), availablePalettes(), paletteOrDefault(s.palette), (p) => t(PALETTE_KEY[p]), (p) => this.change((x) => (x.palette = p)), 'pick-pal');
    for (const b of pal.querySelectorAll<HTMLElement>('.chip')) b.style.setProperty('--chip', css(PALETTES[b.dataset.value as PaletteId].primary));
    col.append(pal);
    col.append(button(t('achievements'), () => this.open('achievements'), false, 'open-achievements'));
    col.append(button(t('settings'), () => this.open('settings'), false, 'open-settings'));
    const track = this.info.nowPlaying();
    const playing = el('div', 'note dim', track === '' ? '' : `♪ ${track.toLowerCase()}`);
    playing.id = 'now-playing';
    col.append(playing);
    col.append(this.stores());
  }

  private renderPause(col: El): void {
    col.append(el('div', 'title small', t('paused')));
    col.append(button(t('resume'), () => this.actions.resume(), true, 'resume'));
    col.append(button(t('restart'), () => this.actions.restart(), false, 'restart'));
    if (this.s.music) col.append(button(t('nextTrack'), () => this.actions.nextTrack(), false, 'next-track'));
    col.append(button(t('settings'), () => this.open('settings'), false, 'open-settings'));
    col.append(button(t('menu'), () => this.actions.menu(), false, 'to-menu'));
  }

  private renderOver(col: El): void {
    const r = this.summary;
    if (!r) return;
    col.append(el('div', 'title small hazard', t('gameOver')));
    if (r.weekly !== null) col.append(el('div', 'note label', t('weekly')));
    const score = el('div', 'score', String(r.score));
    score.id = 'over-score';
    col.append(score);
    const bestText = r.weekly === null ? t('bestScore', { score: r.best }) : t('weeklyBest', { score: r.best });
    col.append(el('div', r.isBest ? 'note best' : 'note', r.isBest ? t('newBest') : bestText));
    const stats = el('div', 'stats');
    stats.append(
      el('div', '', t('gameOverStats', { combo: r.bestCombo, displaced: r.displaced, broken: r.broken })),
      el('div', '', t('gameOverRun', { environment: environmentName(r.environment), modifier: modifierName(r.modifier), seconds: r.seconds.toFixed(0) })),
    );
    col.append(stats);
    if (r.unlocked.length > 0) {
      const box = el('div', 'unlocked');
      box.id = 'unlocked';
      box.append(el('div', 'picker-title', t('webAchievementUnlocked')));
      for (const a of r.unlocked) box.append(el('div', 'ach on', `★ ${achievementTitle(a)}`));
      col.append(box);
    }
    col.append(button(t('again'), () => this.actions.restart(), true, 'again'));
    if (r.isBest) col.append(button(t('share'), () => this.actions.share(r), false, 'share'));
    col.append(button(t('menu'), () => this.actions.menu(), false, 'to-menu'));
    col.append(this.stores());
  }

  private open(sub: 'settings' | 'achievements'): void {
    this.sub = sub;
    this.render();
  }

  private back(): El {
    return button(t('back'), () => {
      this.sub = null;
      this.render();
    }, true, 'back');
  }

  private renderAchievements(col: El): void {
    const unlocked = new Set(this.info.progress().unlocked);
    const ids = Object.keys(ACHIEVEMENTS) as AchievementId[];
    col.append(el('div', 'title small', t('achievements')));
    col.append(el('div', 'note', `${ids.filter((a) => unlocked.has(ACHIEVEMENTS[a])).length} / ${ids.length}`));
    const list = el('div', 'achievements');
    list.id = 'achievement-list';
    for (const a of ids) {
      const on = unlocked.has(ACHIEVEMENTS[a]);
      const row = el('div', on ? 'ach on' : 'ach');
      row.dataset.id = a;
      row.append(el('div', 'ach-title', `${on ? '★' : '☆'} ${achievementTitle(a)}`), el('div', 'ach-desc', achievementDescription(a)));
      list.append(row);
    }
    col.append(list);
    col.append(this.back());
  }

  private renderSettings(col: El): void {
    const s = this.s;
    col.append(el('div', 'title small', t('settings')));
    col.append(picker(t('quality'), QUALITIES, s.quality, (q) => t(QUALITY_KEY[q]), (q) => this.change((x) => (x.quality = q)), 'pick-quality'));
    col.append(toggle(t('sound'), s.sound, (v) => this.change((x) => (x.sound = v)), 'tg-sound'));
    col.append(toggle(t('music'), s.music, (v) => this.change((x) => (x.music = v)), 'tg-music'));
    if (this.info.hapticsSupported) col.append(toggle(t('haptics'), s.haptics, (v) => this.change((x) => (x.haptics = v)), 'tg-haptics'));
    col.append(toggle(t('reducedFlashes'), s.reducedFlashes, (v) => this.change((x) => (x.reducedFlashes = v)), 'tg-calm'));
    col.append(toggle(t('debugOverlay'), s.debugOverlay, (v) => this.change((x) => (x.debugOverlay = v)), 'tg-debug'));
    col.append(this.back());
  }

  private stores(): El {
    const box = el('div', 'stores', t('webFullGame'));
    const link = (label: string, href: string): El => {
      const a = el('a', '', label) as HTMLAnchorElement;
      a.href = href;
      a.target = '_blank';
      a.rel = 'noopener';
      a.addEventListener('click', (e) => e.stopPropagation());
      return a;
    };
    box.append(link('App Store', STORES.appStore), link('Google Play', STORES.googlePlay));
    return box;
  }
}
