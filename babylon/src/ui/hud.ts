// DOM overlay only (ESLint: no Babylon in ui/). The game passes plain numbers in.
import { tuning } from '../rules/tuning';
import type { MessageKey } from './generated/l10n';
import { t } from './l10n';

const TIER_KEYS: readonly MessageKey[] = ['heatTier1', 'heatTier1', 'heatTier2', 'heatTier3', 'heatTierOverdrive'];

const ACH_SECONDS = 2.6;

export const byId = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T;

/** Store links: the web is a free demo next to the paid-free store app (plan 06, R4). */
export const STORES = {
  appStore: 'https://apps.apple.com/app/id6808586613',
  googlePlay: 'https://play.google.com/store/apps/details?id=com.ol1n.puff',
};

export class Hud {
  private readonly root = byId('hud');
  private readonly score = byId('score');
  private readonly mult = byId('mult');
  private readonly hp = byId('hp');
  private readonly press = byId('press');
  private readonly pause = byId<HTMLButtonElement>('pause');
  private readonly toast = byId('toast');
  private readonly track = byId('track');
  private readonly achToast = byId('achtoast');
  private trackKey = '';
  private achQueue: { label: string; title: string }[] = [];
  private achLeft = 0;
  private last = '';
  /** The heat tier last announced, and how long its name stays up (hud.dart). */
  private tier = 0;
  private toastLeft = 0;
  private toastKey = '';

  constructor(onPause: () => void) {
    this.pause.setAttribute('aria-label', t('webPause'));
    this.pause.addEventListener('click', (e) => {
      e.stopPropagation();
      onPause();
    });
  }

  set visible(v: boolean) {
    this.root.hidden = !v;
  }

  update(score: number, multiplier: number, combo: number, hp: number, maxHp: number, pressure: number): void {
    const key = `${score}|${multiplier}|${combo}|${hp}|${pressure.toFixed(2)}`;
    if (key === this.last) return;
    this.last = key;
    this.score.textContent = String(score);
    this.mult.textContent = combo > 0 ? `×${multiplier.toFixed(2)}` : '';
    this.hp.textContent = '●'.repeat(Math.max(0, hp)) + '○'.repeat(Math.max(0, maxHp - hp));
    this.press.style.transform = `scaleX(${pressure})`;
    this.press.classList.toggle('hot', pressure > 0.8);
  }

  /** Announces a new heat tier in the middle of the screen; the first one arrives quietly. */
  heat(tier: number, playing: boolean, dt: number): void {
    if (tier > this.tier && tier > 1) this.toastLeft = tuning.tierToastSeconds;
    this.tier = tier;
    this.toastLeft = playing ? Math.max(0, this.toastLeft - dt) : 0;
    const alpha = Math.round(Math.min(1, this.toastLeft / 0.4) * 6) / 6;
    const key = alpha > 0 ? `${tier}|${alpha}` : '';
    if (key === this.toastKey) return;
    this.toastKey = key;
    this.toast.textContent = alpha > 0 ? t(TIER_KEYS[Math.min(tier, 4)]) : '';
    this.toast.style.opacity = String(alpha);
    this.toast.classList.toggle('over', tier >= 4);
  }

  /** jukebox.dart toastText: the title of a freshly started track under the pressure bar. */
  nowPlaying(text: string, opacity: number): void {
    const alpha = Math.round(opacity * 6) / 6;
    const key = text === '' ? '' : `${text}|${alpha}`;
    if (key === this.trackKey) return;
    this.trackKey = key;
    this.track.textContent = text;
    this.track.style.opacity = String(text === '' ? 0 : alpha);
  }

  /** Queues unlocked achievements; each shows for ACH_SECONDS above whatever screen is up. */
  achievements(label: string, titles: readonly string[]): void {
    for (const title of titles) this.achQueue.push({ label, title });
  }

  /** Leaving the game-over screen drops what is still queued: that screen lists them anyway. */
  clearAchievements(): void {
    this.achQueue = [];
    this.achLeft = 0;
    this.achToast.hidden = true;
  }

  /** Advances the achievement toast; runs every frame, also outside a run. */
  tick(dt: number): void {
    if (this.achLeft > 0) {
      this.achLeft -= dt;
      if (this.achLeft > 0) return;
      this.achToast.hidden = true;
    }
    const next = this.achQueue.shift();
    if (!next) return;
    this.achLeft = ACH_SECONDS;
    const small = document.createElement('small');
    small.textContent = next.label;
    this.achToast.replaceChildren(small, `★ ${next.title}`);
    this.achToast.hidden = false;
  }

  /** Screen flash on a blast; weaker with reduced flashes (calm). */
  flash(strength: number): void {
    if (strength <= 0) return;
    document.body.style.setProperty('--boom', String(0.18 * strength));
    document.body.classList.remove('boom');
    void document.body.offsetWidth;
    document.body.classList.add('boom');
  }
}
