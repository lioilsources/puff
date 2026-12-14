// lib/app/overlays.dart as DOM: main menu, pause, game over and settings. The game hands in
// callbacks and plain numbers; nothing here touches Babylon or the physics.
import { MODIFIER_KINDS, type ModifierKind } from '../rules/modifier';
import { BUILT_IN_SEASONS, seasonActiveAt } from '../rules/season';
import type { EnvironmentKind } from '../rules/tuning';
import { PALETTES } from './generated/palette';
import type { MessageKey } from './generated/l10n';
import { STORES } from './hud';
import { t } from './l10n';
import { ENVIRONMENTS, QUALITIES, saveSettings, type Quality, type Settings } from './settings';

export type PaletteId = keyof typeof PALETTES;

/** Palette.available: the built-ins plus whatever season is on now. */
export function availablePalettes(now = Date.now()): PaletteId[] {
  const seasonal = new Set(BUILT_IN_SEASONS.map((s) => s.palette.name));
  const active = new Set(BUILT_IN_SEASONS.filter((s) => seasonActiveAt(s, now)).map((s) => s.palette.name));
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

export const environmentName = (e: EnvironmentKind): string => t(ENV_KEY[e]);
export const modifierName = (m: ModifierKind): string => t(MOD_KEY[m]);

export interface OverlayActions {
  play(): void;
  resume(): void;
  restart(): void;
  menu(): void;
  /** Something in the settings changed (already saved); the game applies what it uses. */
  settingsChanged(s: Settings): void;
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
}

type El = HTMLElement;

function el(tag: string, cls: string, text?: string): El {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

function button(label: string, onTap: () => void, primary = false, id?: string): El {
  const b = el('button', primary ? 'neon primary' : 'neon', label);
  if (id) b.id = id;
  b.addEventListener('click', (e) => {
    e.stopPropagation();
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
    onChange(!value);
  });
  return b;
}

export type Screen = 'none' | 'menu' | 'pause' | 'over';

export class Overlays {
  private readonly root: El;
  private screen: Screen = 'none';
  private settingsOpen = false;
  private summary: RunSummary | null = null;

  constructor(private readonly s: Settings, private readonly actions: OverlayActions) {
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
    this.settingsOpen = false;
    if (summary) this.summary = summary;
    this.render();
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
    this.root.dataset.screen = this.settingsOpen ? 'settings' : this.screen;
    this.root.classList.toggle('light', this.screen === 'menu' && !this.settingsOpen);
    const col = el('div', 'col');
    if (this.settingsOpen) this.renderSettings(col);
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
    col.append(picker(t('environmentTitle'), ENVIRONMENTS, s.environment, environmentName, (e) => this.change((x) => (x.environment = e)), 'pick-env'));
    col.append(picker(t('modifierTitle'), MODIFIER_KINDS, s.modifier, modifierName, (m) => this.change((x) => (x.modifier = m)), 'pick-mod'));
    const pal = picker(t('paletteTitle'), availablePalettes(), paletteOrDefault(s.palette), (p) => t(PALETTE_KEY[p]), (p) => this.change((x) => (x.palette = p)), 'pick-pal');
    for (const b of pal.querySelectorAll<HTMLElement>('.chip')) b.style.setProperty('--chip', css(PALETTES[b.dataset.value as PaletteId].primary));
    col.append(pal);
    col.append(button(t('settings'), () => this.openSettings(), false, 'open-settings'));
    col.append(this.stores());
  }

  private renderPause(col: El): void {
    col.append(el('div', 'title small', t('paused')));
    col.append(button(t('resume'), () => this.actions.resume(), true, 'resume'));
    col.append(button(t('restart'), () => this.actions.restart(), false, 'restart'));
    col.append(button(t('settings'), () => this.openSettings(), false, 'open-settings'));
    col.append(button(t('menu'), () => this.actions.menu(), false, 'to-menu'));
  }

  private renderOver(col: El): void {
    const r = this.summary;
    if (!r) return;
    col.append(el('div', 'title small hazard', t('gameOver')));
    const score = el('div', 'score', String(r.score));
    score.id = 'over-score';
    col.append(score);
    col.append(el('div', r.isBest ? 'note best' : 'note', r.isBest ? t('newBest') : t('bestScore', { score: r.best })));
    const stats = el('div', 'stats');
    stats.append(
      el('div', '', t('gameOverStats', { combo: r.bestCombo, displaced: r.displaced, broken: r.broken })),
      el('div', '', t('gameOverRun', { environment: environmentName(r.environment), modifier: modifierName(r.modifier), seconds: r.seconds.toFixed(0) })),
    );
    col.append(stats);
    col.append(button(t('again'), () => this.actions.restart(), true, 'again'));
    col.append(button(t('menu'), () => this.actions.menu(), false, 'to-menu'));
    col.append(this.stores());
  }

  private openSettings(): void {
    this.settingsOpen = true;
    this.render();
  }

  private renderSettings(col: El): void {
    const s = this.s;
    col.append(el('div', 'title small', t('settings')));
    col.append(picker(t('quality'), QUALITIES, s.quality, (q) => t(QUALITY_KEY[q]), (q) => this.change((x) => (x.quality = q)), 'pick-quality'));
    col.append(toggle(t('sound'), s.sound, (v) => this.change((x) => (x.sound = v)), 'tg-sound'));
    col.append(toggle(t('music'), s.music, (v) => this.change((x) => (x.music = v)), 'tg-music'));
    col.append(toggle(t('reducedFlashes'), s.reducedFlashes, (v) => this.change((x) => (x.reducedFlashes = v)), 'tg-calm'));
    col.append(toggle(t('debugOverlay'), s.debugOverlay, (v) => this.change((x) => (x.debugOverlay = v)), 'tg-debug'));
    col.append(button(t('back'), () => {
      this.settingsOpen = false;
      this.render();
    }, true, 'back'));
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
