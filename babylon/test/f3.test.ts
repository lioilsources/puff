// F3 pieces without a Dart golden: plural strings, weekly best and achievement storage, remote seasons
// on the palette list, the demo scripts and the vibration patterns.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { emptyProgress } from '../src/rules/achievements';
import { gameRandom } from '../src/rules/random';
import { RemoteConfig } from '../src/rules/season';
import { DemoDriver, DEMO_SCRIPTS, demoScript, type DemoHost, type Phase } from '../src/game/demo';
import { Haptics } from '../src/game/haptics';
import { format } from '../src/ui/l10n';
import { availablePalettes } from '../src/ui/overlays';
import { DEFAULTS, parseProgress, parseSettings, submitWeekly, weeklyBestFor } from '../src/ui/settings';

describe('plurals', () => {
  it('picks =N first, then the CLDR category of the locale', () => {
    expect(format('en', 'weeklyDaysLeft', { days: 0 })).toBe('last day');
    expect(format('en', 'weeklyDaysLeft', { days: 1 })).toBe('1 day left');
    expect(format('en', 'weeklyDaysLeft', { days: 6 })).toBe('6 days left');
    expect(format('cs', 'weeklyDaysLeft', { days: 1 })).toBe('zbývá 1 den');
    expect(format('cs', 'weeklyDaysLeft', { days: 3 })).toBe('zbývají 3 dny');
    expect(format('cs', 'weeklyDaysLeft', { days: 5 })).toBe('zbývá 5 dní');
    expect(format('ru', 'weeklyDaysLeft', { days: 21 })).toBe('остался 21 день');
    expect(format('ja', 'weeklyDaysLeft', { days: 4 })).toBe('残り4日');
  });

  it('keeps placeholders it has no value for, and plain ones still work', () => {
    expect(format('en', 'shareText', { score: 9 })).toBe('My new best in Puff: 9. Can you beat it? {link}');
    expect(format('en', 'weeklyBest', { score: 120 })).toBe('week best · 120');
  });
});

describe('weekly best and achievements storage', () => {
  it('keeps only the latest week, like PuffSettings', () => {
    const s = parseSettings(null);
    expect(s.weeklyBest).toBeNull();
    expect(submitWeekly(s, 'w3', 100)).toBe(true);
    expect(submitWeekly(s, 'w3', 90)).toBe(false);
    expect(weeklyBestFor(s, 'w3')).toBe(100);
    expect(submitWeekly(s, 'w4', 10)).toBe(true);
    expect(weeklyBestFor(s, 'w3')).toBe(0);
    expect(parseSettings(JSON.stringify(s)).weeklyBest).toEqual({ id: 'w4', score: 10 });
    expect(parseSettings('{"weeklyBest":{"id":3,"score":"x"},"haptics":0}')).toEqual(DEFAULTS);
  });

  it('progress survives a round trip and garbage starts from zero', () => {
    const p = { runs: 4, environments: ['vacuum'], modifiers: ['magnet'], palettes: ['Acid'], unlocked: ['puff.ach.first_run'] };
    expect(parseProgress(JSON.stringify(p))).toEqual(p);
    expect(parseProgress('{oops')).toEqual(emptyProgress());
    expect(parseProgress('{"runs":-3,"unlocked":[1,"x"]}')).toEqual({ ...emptyProgress(), unlocked: ['x'] });
  });
});

describe('seasons from the remote config', () => {
  const december = Date.UTC(2026, 11, 15);
  it('a remote switch-off hides Holiday in season, a remote window shows it out of season', () => {
    expect(availablePalettes(december, RemoteConfig.EMPTY)).toContain('holiday');
    expect(availablePalettes(december, RemoteConfig.parse('{"seasons":[{"name":"Holiday","enabled":false}]}'))).not.toContain('holiday');
    const july = Date.UTC(2026, 6, 1);
    expect(availablePalettes(july, RemoteConfig.EMPTY)).not.toContain('holiday');
    expect(availablePalettes(july, RemoteConfig.parse('{"seasons":[{"name":"Holiday","from":"2026-06-01","until":"2026-08-01"}]}'))).toContain('holiday');
  });

  it('palettes defined only remotely are not offered on the web', () => {
    const c = RemoteConfig.parse(
      '{"seasons":[{"name":"Spooky","from":"2026-01-01","until":"2027-01-01","colors":{"bg":"#000000","bgAlt":"#111111","primary":"#ff8800","secondary":"#ffaa00","accent":"#ffffff","hazard":"#ff0000","glow":"#ffeecc"}}]}',
    );
    expect(c.palettesAt(december).map((p) => p.name)).toContain('Spooky');
    expect(availablePalettes(december, c)).toHaveLength(7);
  });
});

class FakeHost implements DemoHost {
  phase: Phase = 'menu';
  world = { x: 9, y: 18 };
  log: string[] = [];
  holding = false;
  start(): void {
    this.phase = 'playing';
    this.log.push('start');
  }
  startWeekly(): boolean {
    this.phase = 'playing';
    this.log.push('weekly');
    return true;
  }
  down(): void {
    this.holding = true;
    this.log.push('down');
  }
  move(): void {}
  up(): void {
    this.holding = false;
    this.log.push('up');
  }
  shapes() {
    return [{ x: 1, y: 1 }, { x: 1.2, y: 0.8 }, { x: -3, y: 2 }];
  }
  skip(s: number): void {
    this.log.push(`skip${s}`);
  }
  nextModifier(): void {
    this.log.push('mod');
  }
  nextEnvironment(): void {
    this.log.push('env');
  }
  nextPalette(): void {
    this.log.push('pal');
  }
}

const run = (id: string | null, seconds: number): FakeHost => {
  const h = new FakeHost();
  const d = new DemoDriver(h, gameRandom(5), demoScript(id));
  for (let i = 0; i < seconds * 60; i++) d.update(1 / 60);
  return h;
};

describe('demo scripts', () => {
  it('every feature id of the PORT.md table has a script; unknown ids play the plain driver', () => {
    expect(Object.keys(DEMO_SCRIPTS).sort()).toEqual(
      ['combo', 'core', 'drag', 'drain', 'environments', 'fracture', 'heat', 'hold', 'modifiers', 'overpressure', 'palettes', 'release', 'web-play', 'weekly'].sort(),
    );
    expect(demoScript('nope')).toEqual(demoScript(null));
  });

  it('core never touches, weekly starts the week, heat skips once, cycling scripts switch on time', () => {
    expect(run('core', 20).log).toEqual(['start']);
    expect(run('weekly', 6).log[0]).toBe('weekly');
    expect(run('heat', 10).log.filter((x) => x.startsWith('skip'))).toEqual(['skip150']);
    expect(run('modifiers', 4 + 17).log.filter((x) => x === 'mod')).toHaveLength(2);
    expect(run('palettes', 4 + 11).log.filter((x) => x === 'pal')).toHaveLength(2);
    expect(run(null, 20).log.filter((x) => x === 'down').length).toBeGreaterThan(3);
  });

  it('a hold always ends with a release', () => {
    for (const id of Object.keys(DEMO_SCRIPTS)) {
      const h = run(id, 30);
      expect(h.log.filter((x) => x === 'down').length - h.log.filter((x) => x === 'up').length).toBeLessThanOrEqual(1);
    }
  });
});

describe('haptics', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('pulses grow with energy and heat lowers the heavy threshold; fractures are throttled', () => {
    const vibrate = vi.fn(() => true);
    vi.stubGlobal('navigator', { vibrate });
    const h = new Haptics();
    h.onExplosion('fizzle', 0.9, 0);
    h.onExplosion('pressure', 0.2, 0);
    h.onExplosion('pressure', 0.6, 0);
    h.onExplosion('pressure', 0.6, 1);
    h.onExplosion('pressure', 0.9, 0);
    h.onFracture();
    h.onFracture();
    h.update(0.1);
    h.onFracture();
    h.enabled = false;
    h.onCoreHit();
    expect(vibrate.mock.calls.map((c) => (c as unknown[])[0])).toEqual([6, 10, 20, 35, 35, 10, 10]);
  });
});
