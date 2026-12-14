// DOM overlay only (ESLint: no Babylon in ui/). The game passes plain numbers in.
import { t } from './l10n';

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
  private last = '';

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

  /** Screen flash on a blast; weaker with reduced flashes (calm). */
  flash(strength: number): void {
    if (strength <= 0) return;
    document.body.style.setProperty('--boom', String(0.18 * strength));
    document.body.classList.remove('boom');
    void document.body.offsetWidth;
    document.body.classList.add('boom');
  }
}
