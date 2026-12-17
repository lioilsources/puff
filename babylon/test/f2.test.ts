// F2 pieces without a Dart golden: force helpers (simple closed forms), settings parsing, palettes.
import { describe, expect, it } from 'vitest';
import { rippleNudge, WaterRipple } from '../src/rules/ripples';
import { environment, tuning as T, windAt } from '../src/rules/tuning';
import { availablePalettes } from '../src/ui/overlays';
import { DEFAULTS, parseSettings } from '../src/ui/settings';

describe('forces', () => {
  it('wind only in air, sinusoidal over its period', () => {
    expect(windAt(environment('vacuum'), 1)).toEqual({ x: 0, y: 0 });
    const air = environment('air');
    expect(windAt(air, air.windPeriod / 4).x).toBeCloseTo(air.windAmplitude);
    expect(windAt(air, air.windPeriod / 2).x).toBeCloseTo(0);
  });

  it('ripple pulls toward the oncoming crest, pushes behind it, nothing away from it', () => {
    const r = new WaterRipple({ x: 0, y: 0 }, 1);
    r.age = 1;
    const front = r.radius;
    expect(rippleNudge(r, { x: front + T.waterRippleWidth / 2, y: 0 }).x).toBeLessThan(0);
    expect(rippleNudge(r, { x: front - T.waterRippleWidth / 2, y: 0 }).x).toBeGreaterThan(0);
    expect(rippleNudge(r, { x: front + T.waterRippleWidth * 2, y: 0 })).toEqual({ x: 0, y: 0 });
  });
});

describe('settings', () => {
  it('defaults on nothing or garbage', () => {
    expect(parseSettings(null)).toEqual(DEFAULTS);
    expect(parseSettings('{oops')).toEqual(DEFAULTS);
    expect(parseSettings('{"quality":"ultra","environment":"lava","sound":1}')).toEqual(DEFAULTS);
  });

  it('keeps valid values', () => {
    const s = parseSettings('{"quality":"low","modifier":"gravityWell","environment":"water","music":false,"highScores":{"water":42,"air":"x"}}');
    expect(s).toMatchObject({ quality: 'low', modifier: 'gravityWell', environment: 'water', music: false, highScores: { water: 42 } });
  });
});

describe('palettes', () => {
  it('holiday only in season', () => {
    expect(availablePalettes(Date.UTC(2026, 11, 14))).toContain('holiday');
    expect(availablePalettes(Date.UTC(2026, 6, 1))).not.toContain('holiday');
    expect(availablePalettes(Date.UTC(2026, 6, 1))).toContain('cyberpunk');
  });
});
