// Puff in the browser. Hold to grow a pressure cloud, drag it, release: the blast (rules/blast.ts,
// golden-vector exact) pushes planck.js bodies, strong hits fracture (rules/fracture.ts), shapes
// hitting the core cost a life. The selected modifier and the environment's forces run in fields.ts,
// particles, arcs, shake and the post chain in fx.ts; menu, pause, game over and settings are DOM
// overlays (ui/overlays.ts). Sound and music in audio.ts, vibration in haptics.ts; the weekly challenge,
// achievements (localStorage) and the share card as in the app.
// URL: ?seed=<n> repeats the spawns, ?env=, ?palette=, ?modifier= override the saved choice for this
// visit (not saved), ?weekly shows the weekly challenge before its launch, ?debug shows fps and body
// count, ?demo plays by itself, ?demo=<id> one feature of the PORT.md table (demo.ts).
import { Engine } from '@babylonjs/core/Engines/engine';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Body, Contact } from 'planck';
import { Vec2 } from 'planck';
import { computeBlast, magnitude, radiusOfEffect } from '../rules/blast';
import { Charge, PuffEnergyCurve } from '../rules/energy';
import { FractureRules } from '../rules/fracture';
import { heatAt, heatLerp, tierOf } from '../rules/heat';
import { AchievementRules, type AchievementId } from '../rules/achievements';
import { MODIFIER_KINDS, type ExplosionKind, type ModifierKind } from '../rules/modifier';
import { gameRandom } from '../rules/random';
import { ScoreModel } from '../rules/score';
import { canFracture } from '../rules/shapes';
import { Spawner } from '../rules/spawner';
import { blastImpulseScale, blastRadiusScale, environment, tuning as T, windAt, type EnvironmentKind } from '../rules/tuning';
import type { Vec } from '../rules/vec';
import { WeeklyChallenge } from '../rules/weekly';
import { showFps } from '../ui/fps';
import { PALETTES } from '../ui/generated/palette';
import { byId, Hud } from '../ui/hud';
import { locale, t } from '../ui/l10n';
import { achievementTitle, applyTheme, availablePalettes, environmentName, modifierName, Overlays, paletteOrDefault, setRemoteConfig, type RunSummary } from '../ui/overlays';
import { RemoteConfigLoader } from '../ui/remote';
import { ENVIRONMENTS, loadProgress, loadSettings, saveProgress, submitScore, submitWeekly, weeklyBestFor, type Settings } from '../ui/settings';
import { shareCard, type ShareResult } from '../ui/share';
import { GameAudio } from './audio';
import { DemoDriver, demoScript, type Phase } from './demo';
import { Fields, type DetonateOptions } from './fields';
import { Fx, roleForShape } from './fx';
import { Haptics, hapticsSupported } from './haptics';
import { addCore, addShape, createWorld, dataOf, type ShapeData } from './physics';
import { PuffScene } from './scene';
import '../ui/style.css';

const STEP = 1 / 60;
const q = new URLSearchParams(location.search);
const seedParam = q.get('seed');
const seed = seedParam === null ? undefined : Number(seedParam);
const demo = q.has('demo');
const settings = loadSettings();
const progress = loadProgress();
/** main.dart _rules: six palettes for allPalettes, as the app (the seasonal one is extra). */
const achievementRules = new AchievementRules(T.comboStep, 6);
const remote = new RemoteConfigLoader((c) => {
  setRemoteConfig(c);
  applySettings(settings);
  if (phase === 'menu') overlays.refresh();
});
setRemoteConfig(remote.config);
/** main.dart weekly: the week's challenge unless the remote config switched it off; ?weekly previews it. */
const currentWeek = (): WeeklyChallenge | null => (remote.config.weekly ? WeeklyChallenge.at(Date.now(), q.has('weekly')) : null);
/** The weekly challenge this run belongs to; null for a free run. */
let week: WeeklyChallenge | null = null;
// URL overrides, like the Dart --dart-define preview switches: this visit only, nothing saved.
const override = {
  env: ENVIRONMENTS.find((e) => e === q.get('env')) ?? null,
  modifier: MODIFIER_KINDS.find((m) => m === q.get('modifier')) ?? null,
  palette: q.get('palette'),
};
const envKind = (): EnvironmentKind => week?.environment ?? override.env ?? settings.environment;
const modKind = (): ModifierKind => week?.modifier ?? override.modifier ?? settings.modifier;
const paletteId = (): keyof typeof PALETTES => paletteOrDefault(override.palette ?? settings.palette);
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const calm = (): boolean => settings.reducedFlashes || reducedMotion.matches;
const debug = (): boolean => q.has('debug') || settings.debugOverlay;
/** PuffGame.intensity: flashes, shake and aberration at a fraction when calm. */
const intensity = (): number => (calm() ? T.calmIntensity : 1);

document.documentElement.lang = locale;
const canvas = byId<HTMLCanvasElement>('game');
const engine = new Engine(canvas, true, { preserveDrawingBuffer: false, stencil: true }, true);
const view = new PuffScene(engine, PALETTES[paletteId()]);
const fx = new Fx(view.scene, view.camera, PALETTES[paletteId()], engine.webGLVersion > 1, (p) => view.toUv(p), () => view.viewHeight);
applyTheme(paletteId());
const audio = new GameAudio(`${import.meta.env.BASE_URL}assets/audio/`);
const haptics = new Haptics();
const fractureRules = new FractureRules(T.fractureMaxDepth, T.minFragmentSize);
const curve = new PuffEnergyCurve(T.tOverpressure, T.easeInDuration);

interface Cloud {
  pos: Vec;
  target: Vec;
  charge: Charge;
  radius: number;
  time: number;
  /** Shiver while bodies inside drain it (cloud.dart). */
  jitter: Vec;
}

let env = environment(envKind());
let world = createWorld(env);
let random = gameRandom(seed);
let spawner = new Spawner(random);
let score = new ScoreModel(T);
let meshes = new Map<Body, Mesh>();
let cloud: Cloud | null = null;
let hp = T.coreHp;
/** core.dart hitFlash: 1 on a hit, decays at 3/s. */
let coreFlash = 0;
let elapsed = 0;
let phase: Phase = 'menu';
/** Background and FX clock; stops while paused, like the Flame update. */
let clock = 0;
// What this run did, for achievements (PuffGame.runRecord).
let maxTier = 0;
let firstCoreHitAt: number | null = null;
let perfectReleases = 0;
let lastShare: ShareResult | null = null;
let lastUnlocked: AchievementId[] = [];

const fields = new Fields(
  {
    get random() {
      return random;
    },
    get playing() {
      return phase === 'playing';
    },
    shapes: () => shapes(),
    detonate: (p, energy, kind, o) => detonateAt(p, energy, kind, o),
    onImpulse: (m) => {
      if (phase === 'playing') score.onImpulse(m);
    },
    onArc: (points, energy) => {
      fx.onArc(points, energy, env.kind, intensity());
      audio.onArc(energy);
    },
  },
  env,
);

const hud = new Hud(() => pause());
const overlays = new Overlays(
  settings,
  {
    play: () => start(),
    weekly: (w) => start(w),
    resume: () => resume(),
    restart: () => start(week),
    menu: () => toMenu(),
    settingsChanged: (s) => applySettings(s),
    click: () => audio.click(),
    nextTrack: () => audio.skip(),
    share: (r) => void share(r),
  },
  {
    weekly: currentWeek,
    nowPlaying: () => audio.nowPlaying?.title ?? '',
    hapticsSupported: hapticsSupported(),
    progress: () => progress,
  },
);

/** The run line of the game-over screen, also the detail of the share card. */
const runLine = (r: RunSummary): string =>
  t('gameOverRun', { environment: environmentName(r.environment), modifier: modifierName(r.modifier), seconds: r.seconds.toFixed(0) });

async function share(r: RunSummary): Promise<void> {
  const link = `${location.origin}${location.pathname}`;
  lastShare = await shareCard(PALETTES[paletteId()], r.score, r.weekly === null ? t('newBest') : t('weekly'), runLine(r), t('shareText', { score: r.score, link }));
}

function applySettings(s: Settings): void {
  // A new environment from the menu rebuilds the world; a running (or weekly) run keeps its own.
  if (phase === 'menu' && environment(envKind()) !== env) reset();
  view.setPalette(PALETTES[paletteId()]);
  fx.setPalette(PALETTES[paletteId()]);
  applyTheme(paletteId());
  applyQuality(s.quality);
  fields.modifier = modKind();
  byId('fps').hidden = !debug();
  audio.soundEnabled = s.sound;
  // Scripted demo runs stay without music, as PUFF_DEMO does in the app.
  audio.musicEnabled = s.music && !demo;
  haptics.enabled = s.haptics;
}

function applyQuality(q: Settings['quality']): void {
  const dpr = window.devicePixelRatio || 1;
  engine.setHardwareScalingLevel(q === 'low' ? 1 : q === 'med' ? 1 / Math.min(dpr, 1.5) : 1 / dpr);
  fx.setQuality(q);
  resize();
}

function setPhase(next: Phase): void {
  phase = next;
  audio.setPhase(next, env.kind);
  hud.clearAchievements();
  document.body.dataset.phase = next;
  hud.visible = next === 'playing';
  if (next === 'playing') overlays.show('none');
  else if (next === 'menu') overlays.show('menu');
  else if (next === 'paused') overlays.show('pause');
}

function reset(): void {
  for (const m of meshes.values()) m.dispose();
  env = environment(envKind());
  world = createWorld(env);
  random = gameRandom(seed);
  // PuffGame.startGame(challenge): the week's spawns come from its own seed.
  spawner = new Spawner(week ? gameRandom(week.seed) : random);
  score = new ScoreModel(T);
  meshes = new Map();
  cloud = null;
  pointer = null;
  hp = T.coreHp;
  coreFlash = 0;
  elapsed = 0;
  maxTier = 0;
  firstCoreHitAt = null;
  perfectReleases = 0;
  fields.reset(env);
  fx.reset();
  fields.modifier = modKind();
  addCore(world, T.coreRadius);
  world.on('begin-contact', onContact);
}

/** Starts a run; with a challenge it is the week's run (its environment, modifier and spawn seed). */
function start(challenge: WeeklyChallenge | null = null): void {
  week = challenge;
  reset();
  setPhase('playing');
}

function pause(): void {
  if (phase !== 'playing') return;
  cloud = null;
  pointer = null;
  setPhase('paused');
}

function resume(): void {
  if (phase === 'paused') setPhase('playing');
}

function toMenu(): void {
  week = null;
  reset();
  setPhase('menu');
}

function gameOver(): void {
  cloud = null;
  pointer = null;
  const e = envKind();
  const previous = week ? weeklyBestFor(settings, week.id) : settings.highScores[e] ?? 0;
  // ?env= and ?seed= runs are previews; they do not touch the saved bests. A weekly run has its own best.
  const counts = override.env === null && seed === undefined && !demo;
  const isBest = week ? !demo && submitWeekly(settings, week.id, score.score) : counts && submitScore(settings, e, score.score);
  const now = week ? weeklyBestFor(settings, week.id) : settings.highScores[e] ?? 0;
  // Achievements: every run but the scripted ones counts, as on the device.
  const unlocked = demo
    ? []
    : achievementRules.record(
        {
          environment: e,
          modifier: modKind(),
          palette: PALETTES[paletteId()].name,
          score: score.score,
          bestCombo: score.bestCombo,
          maxTier,
          seconds: elapsed,
          fractures: score.fractures,
          perfectReleases,
          firstCoreHitAt,
          weekly: week !== null,
        },
        progress,
      );
  if (!demo) saveProgress(progress);
  lastUnlocked = unlocked;
  hud.achievements(t('webAchievementUnlocked'), unlocked.map(achievementTitle));
  phase = 'over';
  audio.setPhase('over', env.kind);
  document.body.dataset.phase = 'over';
  hud.visible = false;
  overlays.show('over', {
    weekly: week?.id ?? null,
    unlocked,
    score: score.score,
    isBest,
    best: Math.max(previous, now),
    bestCombo: score.bestCombo,
    displaced: score.bodiesDisplaced,
    broken: score.fractures,
    environment: e,
    modifier: modKind(),
    seconds: elapsed,
  });
}

function onContact(c: Contact): void {
  const a = c.getFixtureA().getBody();
  const b = c.getFixtureB().getBody();
  const da = dataOf(a);
  const db = dataOf(b);
  if (da?.kind === 'core' && db?.kind === 'shape') return coreHit(db);
  if (db?.kind === 'core' && da?.kind === 'shape') return coreHit(da);
  if (da?.kind === 'shape' && db?.kind === 'shape') {
    const rel = Math.hypot(a.getLinearVelocity().x - b.getLinearVelocity().x, a.getLinearVelocity().y - b.getLinearVelocity().y);
    if (rel > 0.8) da.hitFlash = db.hitFlash = 1;
    if (rel > T.comboHitSpeed && phase === 'playing') score.onShapeHit();
  }
}

function coreHit(s: ShapeData): void {
  if (s.dead) return;
  s.dead = true;
  if (phase !== 'playing') return;
  hp -= 1;
  firstCoreHitAt ??= elapsed;
  audio.onCoreHit();
  haptics.onCoreHit();
  coreFlash = 1;
  fx.onCoreHit(intensity());
  if (!fx.hasPost) hud.flash(0.6 * intensity());
  if (hp <= 0) gameOver();
}

function spawn(spec: Parameters<typeof addShape>[2], p: Vec, v: Vec, angle: number, w: number, gen = 0, depth: number | null = null): void {
  const body = addShape(world, env, spec, p, v, angle, w, gen, depth);
  meshes.set(body, view.shapeMesh(spec));
}

function remove(body: Body): void {
  meshes.get(body)?.dispose();
  meshes.delete(body);
  world.destroyBody(body);
}

function shapes(): [Body, ShapeData][] {
  const out: [Body, ShapeData][] = [];
  for (let b = world.getBodyList(); b; b = b.getNext()) {
    const d = dataOf(b);
    if (d?.kind === 'shape' && !d.dead) out.push([b, d]);
  }
  return out;
}

/** explosion.dart Detonator.detonate. */
function detonateAt(origin: Vec, energy: number, kind: ExplosionKind, o: DetonateOptions = {}): void {
  const heat = heatAt(T.heat, elapsed);
  const radius = radiusOfEffect(T.blast, energy) * blastRadiusScale(heat);
  const impulseScale = (o.impulseMultiplier ?? 1) * blastImpulseScale(heat);
  for (const [body, data] of shapes()) {
    if (o.filter && !o.filter(data)) continue;
    const p = body.getPosition();
    if (Math.hypot(p.x - origin.x, p.y - origin.y) > radius) continue;
    const r = computeBlast({
      params: T.blast,
      origin,
      bodyPos: { x: p.x, y: p.y },
      energy,
      blastMultiplier: env.blastMultiplier * impulseScale,
      randomSign: random.nextBool() ? 1 : -1,
      radiusOverride: radius,
      directionSign: o.directionSign ?? 1,
    });
    if (r === null) continue;
    body.applyLinearImpulse(Vec2(r.impulse.x, r.impulse.y), body.getWorldCenter(), true);
    body.applyAngularImpulse(r.angularImpulse, true);
    if (phase === 'playing') score.onImpulse(magnitude(r));
    if (magnitude(r) > data.spec.breakThreshold && canFracture(data.spec)) data.pendingFracture = r.impulse;
  }
  if (phase === 'playing') score.onBlast();
  audio.onExplosion(kind, energy, env.kind, heat);
  haptics.onExplosion(kind, energy, heat);
  fx.onExplosion(origin, energy, kind, radius, { heat, intensity: intensity(), calm: calm() });
  // Without the post chain (low quality) the flash falls back to the DOM overlay.
  if (kind !== 'fizzle' && !fx.hasPost) hud.flash(intensity());
}
const rot = (v: Vec, a: number): Vec => ({ x: v.x * Math.cos(a) - v.y * Math.sin(a), y: v.x * Math.sin(a) + v.y * Math.cos(a) });

function fractures(): void {
  const live = shapes();
  for (const [body, data] of live) {
    const imp = data.pendingFracture;
    if (!imp) continue;
    data.pendingFracture = null;
    const angle = body.getAngle();
    // fracture.dart: past deepFractureBodies nothing (a Kolos included) splits deeper than usual.
    const own = data.maxDepth ?? T.fractureMaxDepth;
    const depth = live.length < T.deepFractureBodies ? own : Math.min(own, T.fractureMaxDepth);
    const res = fractureRules.fracture(data.spec, data.generation, rot(imp, -angle), depth);
    if (res.fragments.length === 0 && res.dust.length === 0) continue;
    const pos = body.getPosition();
    const vel = body.getLinearVelocity();
    const w = body.getAngularVelocity();
    remove(body);
    if (phase === 'playing') score.onFracture();
    audio.onFracture();
    haptics.onFracture();
    const dust = res.dust.map((d) => {
      const o = rot(d, angle);
      return { x: pos.x + o.x, y: pos.y + o.y };
    });
    fx.onFracture({ x: pos.x, y: pos.y }, { x: vel.x, y: vel.y }, data.spec.kind, res.fragments.length, dust, intensity());
    for (const f of res.fragments) {
      const off = rot(f.offset, angle);
      const l = Math.hypot(off.x, off.y) || 1;
      const out = T.fractureOutwardSpeed * (0.5 + random.nextDouble());
      spawn(
        f.spec,
        { x: pos.x + off.x, y: pos.y + off.y },
        { x: vel.x - w * off.y + (off.x / l) * out, y: vel.y + w * off.x + (off.y / l) * out },
        angle,
        w + (random.nextDouble() - 0.5) * T.fractureSpin,
        data.generation + 1,
        data.maxDepth,
      );
    }
  }
}

function step(dt: number): void {
  if (phase === 'paused') return;
  if (phase === 'playing') {
    elapsed += dt;
    score.update(dt);
  }
  clock += dt;
  coreFlash = Math.max(0, coreFlash - dt * 3);
  haptics.update(dt);
  const heat = heatAt(T.heat, elapsed);
  if (phase === 'playing') maxTier = Math.max(maxTier, tierOf(T.heat, heat));
  const alive = shapes();
  const requests = spawner.update(dt, { heat, tier: tierOf(T.heat, heat), world: view.world, alive: alive.length, env });
  for (const s of requests) spawn(s.spec, s.position, s.velocity, s.angle, s.angularVelocity, 0, s.fractureDepth ?? null);

  if (cloud) {
    const c = cloud;
    const inside = alive.filter(([b, d]) => Math.hypot(b.getPosition().x - c.pos.x, b.getPosition().y - c.pos.y) < c.radius + d.spec.size * 0.6).length;
    c.charge.tick(dt, inside);
    c.time += dt;
    if (c.charge.drainedThisTick) {
      const amp = 0.03 + 0.02 * inside;
      c.jitter = { x: (Math.random() * 2 - 1) * amp, y: (Math.random() * 2 - 1) * amp };
    } else c.jitter = { x: c.jitter.x * 0.6, y: c.jitter.y * 0.6 };
    const rMax = heatLerp(heat, T.cloudRMax, T.cloudRMaxHot, T.cloudRMaxOver);
    c.radius = T.cloudRMin + (rMax - T.cloudRMin) * c.charge.energy;
    const k = 1 - Math.exp(-dt / (T.lagBase + T.lagPerRadius * c.radius));
    c.pos = { x: c.pos.x + (c.target.x - c.pos.x) * k, y: c.pos.y + (c.target.y - c.pos.y) * k };
    if (c.charge.overpressured) release();
  }

  world.step(dt);
  fields.update(dt);
  fractures();
  fx.update(dt, {
    heat,
    env: env.kind,
    gravityY: env.gravityY,
    intensity: intensity(),
    calm: calm(),
    bodies: shapes().map(([b, d]) => {
      const p = b.getPosition();
      const v = b.getLinearVelocity();
      return { position: { x: p.x, y: p.y }, velocity: { x: v.x, y: v.y }, size: d.spec.size, role: roleForShape(d.spec.kind) };
    }),
    wells: fields.wells,
  });
  const hx = view.world.x / 2 + T.despawnMargin;
  const hy = view.world.y / 2 + T.despawnMargin;
  for (const [body, data] of shapes().concat(deadShapes())) {
    const p = body.getPosition();
    if (data.dead || Math.abs(p.x) > hx || Math.abs(p.y) > hy) remove(body);
    else data.hitFlash = Math.max(0, data.hitFlash - dt * 4);
  }
}

function deadShapes(): [Body, ShapeData][] {
  const out: [Body, ShapeData][] = [];
  for (let b = world.getBodyList(); b; b = b.getNext()) {
    const d = dataOf(b);
    if (d?.kind === 'shape' && d.dead) out.push([b, d]);
  }
  return out;
}

function release(): void {
  const c = cloud;
  if (!c) return;
  cloud = null;
  if (phase === 'playing' && AchievementRules.isPerfect(c.charge.energy, c.charge.overpressured)) perfectReleases++;
  fields.release(c.pos, c.charge.releaseEnergy(), c.charge.overpressured);
}

// ── Input ────────────────────────────────────────────────────────────────
const toWorld = (e: PointerEvent): Vec => view.toWorld(e.offsetX, e.offsetY, canvas.clientWidth, canvas.clientHeight);
let pointer: number | null = null;

function down(p: Vec): void {
  cloud = { pos: p, target: p, charge: new Charge(curve, T.tOverpressure, T.overpressurePenalty, T.drainRate), radius: T.cloudRMin, time: 0, jitter: { x: 0, y: 0 } };
}
canvas.addEventListener('pointerdown', (e) => {
  if (phase !== 'playing' || pointer !== null || demo) return;
  pointer = e.pointerId;
  canvas.setPointerCapture(e.pointerId);
  down(toWorld(e));
});
canvas.addEventListener('pointermove', (e) => {
  if (e.pointerId === pointer && cloud) cloud.target = toWorld(e);
});
const up = (e: PointerEvent): void => {
  if (e.pointerId !== pointer) return;
  pointer = null;
  release();
};
canvas.addEventListener('pointerup', up);
canvas.addEventListener('pointercancel', up);
// Browsers start audio only inside a user gesture: the first press anywhere (PLAY at the latest).
for (const type of ['pointerdown', 'keydown', 'click'] as const) window.addEventListener(type, () => audio.unlock(), { capture: true });
window.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' && e.key !== 'p' && e.key !== 'P') return;
  if (phase === 'playing') pause();
  else if (phase === 'paused') resume();
});
// Switching tabs or apps pauses, as the Flutter app does on lifecycle pause.
document.addEventListener('visibilitychange', () => {
  if (document.hidden) pause();
  audio.suspend(document.hidden);
});

const cycle = <V>(values: readonly V[], current: V): V => values[(values.indexOf(current) + 1) % values.length];
const driver = demo
  ? new DemoDriver(
      {
        get phase() {
          return phase;
        },
        get world() {
          return view.world;
        },
        start: () => start(),
        startWeekly: () => {
          const w = currentWeek() ?? WeeklyChallenge.at(Date.now(), true);
          if (w) start(w);
          return w !== null;
        },
        down: (p) => {
          if (phase === 'playing') down(p);
        },
        move: (p) => {
          if (cloud) cloud.target = p;
        },
        up: release,
        shapes: () => shapes().map(([b]) => ({ x: b.getPosition().x, y: b.getPosition().y })),
        skip: (seconds) => {
          elapsed += seconds;
        },
        // The cycling scripts switch through the URL overrides: nothing is saved.
        nextModifier: () => {
          override.modifier = cycle(MODIFIER_KINDS, modKind());
          fields.modifier = modKind();
        },
        nextEnvironment: () => {
          override.env = cycle(ENVIRONMENTS, envKind());
          start(week);
        },
        nextPalette: () => {
          override.palette = cycle(availablePalettes(), paletteId());
          applySettings(settings);
        },
      },
      gameRandom(seed === undefined ? undefined : seed + 1),
      demoScript(q.get('demo')),
    )
  : null;

// ── Loop ─────────────────────────────────────────────────────────────────
function resize(): void {
  engine.resize();
  view.fit(canvas.clientWidth, canvas.clientHeight);
}
window.addEventListener('resize', resize);
reset();
applySettings(settings);
setPhase('menu');
// ?debug: a handle for headless checks (phase, end the run now).
if (q.has('debug')) {
  (window as unknown as { __puff: object }).__puff = {
    get phase() {
      return phase;
    },
    get bodies() {
      return shapes().length;
    },
    get wells() {
      return fields.wells.length;
    },
    get score() {
      return score.score;
    },
    get hp() {
      return hp;
    },
    end: () => phase === 'playing' && gameOver(),
    /** Jump the run clock ahead (heat, Kolos, volleys) without waiting. */
    skip: (seconds: number) => {
      elapsed += seconds;
    },
    get fps() {
      return engine.getFps();
    },
    get particles() {
      return fx.particles.count;
    },
    get kolos() {
      return shapes().filter(([, d]) => d.maxDepth === T.kolosFractureDepth && d.generation === 0).length;
    },
    get weekly() {
      return week?.id ?? null;
    },
    /** Shape positions as fractions of the canvas, to aim real pointer presses at. */
    get targets() {
      return shapes().map(([b]) => ({ x: b.getPosition().x / view.world.x + 0.5, y: b.getPosition().y / view.world.y + 0.5 }));
    },
    get progress() {
      return progress;
    },
    get unlocked() {
      return lastUnlocked;
    },
    get share() {
      return lastShare;
    },
    get audio() {
      return { sound: audio.sound, music: audio.playsSting, track: audio.nowPlaying?.id ?? null };
    },
    /** A perfect release for the achievement checks, as if the player had held to full charge. */
    perfect: () => {
      if (phase === 'playing') perfectReleases++;
    },
  };
}

let acc = 0;
let firstFrame = true;
let shownTrack = '';
engine.runRenderLoop(() => {
  acc = Math.min(acc + engine.getDeltaTime() / 1000, 0.25);
  while (acc >= STEP) {
    driver?.update(STEP);
    step(STEP);
    acc -= STEP;
  }
  for (const [body, mesh] of meshes) {
    const p = body.getPosition();
    view.place(mesh, { x: p.x, y: p.y }, body.getAngle());
    view.setShapeFlash(mesh, (dataOf(body) as ShapeData).hitFlash);
  }
  view.setCore(clock, coreFlash, hp);
  const c = cloud;
  view.setCloud(c && { pos: c.pos, radius: c.radius, energy: c.charge.energy, overpressure: c.charge.overpressureProgress, drained: c.charge.drainedThisTick, time: c.time, jitter: c.jitter });
  view.setShake(fx.shake.offset, fx.shake.angle, fx.shake.zoom);
  view.setBackground(env.kind, clock, fx.bgFlash, env.windAmplitude === 0 ? 0 : windAt(env, fields.time).x / env.windAmplitude, fields.ripples);
  fx.draw(fields.wells, clock);
  hud.update(score.score, score.multiplier, score.combo, environmentName(env.kind).toLocaleUpperCase(), c ? c.charge.energy : null, c ? c.charge.overpressureProgress : 0);
  const frame = engine.getDeltaTime() / 1000;
  hud.heat(phase === 'playing' ? tierOf(T.heat, heatAt(T.heat, elapsed)) : 0, phase === 'playing', frame);
  audio.updateCharge(phase === 'playing' && c ? c.charge.energy : null);
  audio.update(frame);
  hud.nowPlaying(phase === 'playing' ? audio.toastText : '', audio.toastOpacity);
  const track = audio.nowPlaying?.id ?? '';
  if (track !== shownTrack) {
    shownTrack = track;
    overlays.nowPlaying();
  }
  hud.tick(frame);
  view.scene.render();
  if (debug()) showFps(byId('fps'), engine.getFps());
  if (firstFrame) {
    firstFrame = false;
    (window as unknown as { __firstFrameMs: number }).__firstFrameMs = performance.now();
    // Nothing that is not needed for the first frame loads before it.
    setTimeout(() => {
      audio.prefetch();
      void remote.refresh();
    }, 0);
  }
});
