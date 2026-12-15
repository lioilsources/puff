// lib/app/share_card.dart on a 2D canvas: a neon blast in the player's palette with the score over it,
// drawn here rather than captured from the game. Shared through the Web Share API with the PNG when the
// browser can share files, otherwise the PNG is downloaded and the text goes to the clipboard.
import { gameRandom } from '../rules/random';
import type { PALETTES } from './generated/palette';

type Palette = (typeof PALETTES)[keyof typeof PALETTES];

export const CARD = { width: 1080, height: 1350 } as const;

const rgba = (argb: number, alpha = 1): string =>
  `rgba(${(argb >> 16) & 0xff}, ${(argb >> 8) & 0xff}, ${argb & 0xff}, ${alpha})`;

/** Color.lerp toward white. */
const toWhite = (argb: number, t: number): string => {
  const c = (shift: number): number => Math.round(((argb >> shift) & 0xff) + (255 - ((argb >> shift) & 0xff)) * t);
  return `rgb(${c(16)}, ${c(8)}, ${c(0)})`;
};

export function drawCard(c: CanvasRenderingContext2D, p: Palette, score: number, headline: string, detail: string): void {
  const { width, height } = CARD;
  const cx = width / 2;
  const cy = 500;
  const bg = c.createRadialGradient(cx, cy, 0, cx, cy, 900);
  bg.addColorStop(0, rgba(p.bgAlt));
  bg.addColorStop(1, rgba(p.bg));
  c.fillStyle = bg;
  c.fillRect(0, 0, width, height);

  // Same picture for the same score.
  const r = gameRandom(score);
  c.lineCap = 'round';
  c.lineJoin = 'round';
  const glowing = (path: () => void, argb: number, w: number): void => {
    for (const [color, lw, blur] of [[rgba(argb, 0.45), w * 3, 28], [rgba(argb), w, 4], [toWhite(argb, 0.6), w * 0.4, 0]] as const) {
      c.strokeStyle = color;
      c.lineWidth = lw;
      c.shadowColor = color;
      c.shadowBlur = blur;
      c.beginPath();
      path();
      c.stroke();
    }
    c.shadowBlur = 0;
  };

  // Rays.
  const rays = [p.primary, p.accent, p.glow];
  for (let i = 0; i < 30; i++) {
    const a = (i / 30) * Math.PI * 2 + r.nextDouble() * 0.12;
    const from = 130 + r.nextDouble() * 30;
    const to = from + 70 + r.nextDouble() * 190;
    const dx = Math.cos(a);
    const dy = Math.sin(a);
    glowing(() => {
      c.moveTo(cx + dx * from, cy + dy * from);
      c.lineTo(cx + dx * to, cy + dy * to);
    }, rays[i % 3], 7);
  }

  // Shards flying out.
  for (let i = 0; i < 11; i++) {
    const a = (i / 11) * Math.PI * 2 + r.nextDouble() * 0.4;
    const dist = 330 + r.nextDouble() * 110;
    const ax = cx + Math.cos(a) * dist;
    const ay = cy + Math.sin(a) * dist;
    const sides = 3 + r.nextInt(3);
    const size = 22 + r.nextDouble() * 22;
    const spin = r.nextDouble() * Math.PI;
    glowing(() => {
      for (let k = 0; k < sides; k++) {
        const t = spin + (k / sides) * Math.PI * 2;
        const x = ax + Math.cos(t) * size;
        const y = ay + Math.sin(t) * size;
        if (k === 0) c.moveTo(x, y);
        else c.lineTo(x, y);
      }
      c.closePath();
    }, i % 2 === 0 ? p.secondary : p.primary, 6);
  }

  // The cloud at the heart of it.
  glowing(() => c.arc(cx, cy, 92, 0, Math.PI * 2), p.primary, 12);
  c.fillStyle = rgba(p.accent, 0.9);
  c.shadowColor = rgba(p.accent, 0.9);
  c.shadowBlur = 52;
  c.beginPath();
  c.arc(cx, cy, 60, 0, Math.PI * 2);
  c.fill();
  c.shadowBlur = 0;
  c.fillStyle = '#ffffff';
  c.beginPath();
  c.arc(cx, cy, 30, 0, Math.PI * 2);
  c.fill();

  const text = (s: string, top: number, size: number, argb: number, alpha: number, weight: number, spacing: number): void => {
    c.font = `${weight} ${size}px system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif`;
    (c as CanvasRenderingContext2D & { letterSpacing?: string }).letterSpacing = `${spacing}px`;
    c.textAlign = 'center';
    c.textBaseline = 'top';
    c.fillStyle = rgba(argb, alpha);
    c.shadowColor = rgba(argb, 0.8 * alpha);
    c.shadowBlur = size * 0.4;
    c.fillText(s, cx, top, width - 80);
    c.shadowBlur = 0;
  };
  text(headline, 940, 54, p.accent, 1, 700, 10);
  text(String(score), 1000, 170, p.primary, 1, 800, 4);
  text(detail, 1190, 38, p.glow, 0.85, 500, 3);
  text('PUFF', 1258, 46, p.secondary, 1, 800, 18);
}

export async function renderCard(p: Palette, score: number, headline: string, detail: string): Promise<Blob | null> {
  const canvas = document.createElement('canvas');
  canvas.width = CARD.width;
  canvas.height = CARD.height;
  const c = canvas.getContext('2d');
  if (!c) return null;
  drawCard(c, p, score, headline, detail);
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
}

export type ShareResult = 'shared' | 'downloaded' | 'cancelled' | 'failed';

/** ShareCard.share: the system share sheet with the PNG, else a download (and the text to the clipboard). */
export async function shareCard(p: Palette, score: number, headline: string, detail: string, text: string): Promise<ShareResult> {
  try {
    const png = await renderCard(p, score, headline, detail);
    if (!png) return 'failed';
    const file = new File([png], `puff-${score}.png`, { type: 'image/png' });
    if (typeof navigator.share === 'function' && navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file], text });
        return 'shared';
      } catch (e) {
        if ((e as Error).name === 'AbortError') return 'cancelled';
      }
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(png);
    a.download = file.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
    await navigator.clipboard?.writeText(text).catch(() => undefined);
    return 'downloaded';
  } catch {
    return 'failed';
  }
}
