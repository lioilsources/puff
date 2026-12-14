// The generated palette must stay in sync with lib/game/palette.dart (tuning.json is diffed by CI).
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { renderL10n } from '../scripts/gen-l10n';
import { paletteSource } from '../scripts/gen-palette';
import { format, pickLocale } from '../src/ui/l10n';

describe('generated', () => {
  it('ui/generated/palette.ts matches lib/game/palette.dart (npm run gen)', () => {
    const now = readFileSync(fileURLToPath(new URL('../src/ui/generated/palette.ts', import.meta.url)), 'utf8');
    expect(now).toBe(paletteSource());
  });

  it('ui/generated/l10n.ts matches the ARB files (npm run gen)', () => {
    const now = readFileSync(fileURLToPath(new URL('../src/ui/generated/l10n.ts', import.meta.url)), 'utf8');
    expect(now).toBe(renderL10n());
  });
});

describe('l10n', () => {
  it('picks the closest locale, English otherwise', () => {
    expect(pickLocale(['cs-CZ'])).toBe('cs');
    expect(pickLocale(['zh-TW', 'zh-Hant'])).toBe('zh-Hant');
    expect(pickLocale(['xx', 'de-AT'])).toBe('de');
    expect(pickLocale(['xx'])).toBe('en');
  });
  it('fills placeholders and falls back to English per key', () => {
    expect(format('cs', 'bestScore', { score: 12 })).toMatch(/12/);
    expect(format('de', 'webFullGame')).toBe('Full game:');
  });
});
