// Puff in the browser. Hold to grow a pressure cloud, drag it, release: the blast (rules/blast.ts,
// golden-vector exact) pushes planck.js bodies, strong hits fracture (rules/fracture.ts), shapes
// hitting the core cost a life. The selected modifier and the environment's forces run in fields.ts;
// menu, pause, game over and settings are DOM overlays (ui/overlays.ts).
// URL: ?seed=<n> repeats the spawns, ?env=, ?palette=, ?modifier= override the saved choice for this
// visit (not saved), ?debug shows fps and body count, ?demo plays by itself (demo.ts).
import { Engine } from '@babylonjs/core/Engines/engine';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Body, Contact } from 'planck';
import { Vec2 } from 'planck';
import { computeBlast, magnitude, radiusOfEffect } from '../rules/blast';
import { Charge, PuffEnergyCurve } from '../rules/energy';
import { FractureRules } from '../rules/fracture';
import { heatAt, heatLerp } from '../rules/heat';
import { MODIFIER_KINDS, type ExplosionKind, type ModifierKind } from '../rules/modifier';
import { gameRandom } from '../rules/random';
import { ScoreModel } from '../rules/score';
import { canFracture } from '../rules/shapes';
import { Spawner } from '../rules/spawner';
import { blastImpulseScale, blastRadiusScale, environment, tuning as T, type EnvironmentKind } from '../rules/tuning';
import type { Vec } from '../rules/vec';
import { showFps } from '../ui/fps';
import { PALETTES } from '../ui/generated/palette';
import { byId, Hud } from '../ui/hud';
import { locale } from '../ui/l10n';
import { applyTheme, Overlays, paletteOrDefault } from '../ui/overlays';
import { ENVIRONMENTS, loadSettings, submitScore, type Settings } from '../ui/settings';
import { DemoDriver, type Phase } from './demo';
import { Fields, type DetonateOptions } from './fields';
import { addCore, addShape, createWorld, dataOf, type ShapeData } from './physics';
import { PuffScene } from './scene';
import '../ui/style.css';

const STEP = 1 / 60;
const q = new URLSearchParams(location.search);
const seedParam = q.get('seed');
const seed = seedParam === null ? undefined : Number(seedParam);
const demo = q.has('demo');
const settings = loadSettings();
// URL overrides, like the Dart --dart-define preview switches: this visit only, nothing saved.
const override = {
  env: ENVIRONMENTS.find((e) => e === q.get('env')) ?? null,
  modifier: MODIFIER_KINDS.find((m) => m === q.get('modifier')) ?? null,
  palette: q.get('palette'),
};
const envKind = (): EnvironmentKind => override.env ?? settings.environment;
const modKind = (): ModifierKind => override.modifier ?? settings.modifier;
const paletteId = (): keyof typeof PALETTES => paletteOrDefault(override.palette ?? settings.palette);
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const calm = (): boolean => settings.reducedFlashes || reducedMotion.matches;
const debug = (): boolean => q.has('debug') || settings.debugOverlay;

document.documentElement.lang = locale;
const canvas = byId<HTMLCanvasElement>('game');
const engine = new Engine(canvas, true, { preserveDrawingBuffer: false, stencil: true }, true);
const view = new PuffScene(engine, PALETTES[paletteId()]);
applyTheme(paletteId());
const fractureRules = new FractureRules(T.fractureMaxDepth, T.minFragmentSize);
const curve = new PuffEnergyCurve(T.tOverpressure, T.easeInDuration);

interface Cloud {
  pos: Vec;
  target: Vec;
  charge: Charge;
  radius: number;
}

let env = environment(envKind());
let world = createWorld(env);
let random = gameRandom(seed);
let spawner = new Spawner(random);
let score = new ScoreModel(T);
let meshes = new Map<Body, Mesh>();
let cloud: Cloud | null = null;
let hp = T.coreHp;
let elapsed = 0;
let phase: Phase = 'menu';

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
    onArc: () => undefined, // arcs are drawn by the F2 FX pass
  },
  env,
);

const hud = new Hud(() => pause());
const overlays = new Overlays(settings, {
  play: () => start(),
  resume: () => resume(),
  restart: () => start(),
  menu: () => toMenu(),
  settingsChanged: (s) => applySettings(s),
});

function applySettings(s: Settings): void {
  if (override.env === null && environment(s.environment) !== env) {
    env = environment(s.environment);
    if (phase === 'menu') reset();
  }
  view.setPalette(PALETTES[paletteId()]);
  applyTheme(paletteId());
  applyQuality(s.quality);
  fields.modifier = modKind();
  byId('fps').hidden = !debug();
}

function applyQuality(q: Settings['quality']): void {
  const dpr = window.devicePixelRatio || 1;
  engine.setHardwareScalingLevel(q === 'low' ? 1 : q === 'med' ? 1 / Math.min(dpr, 1.5) : 1 / dpr);
  view.setQuality(q);
  resize();
}

function setPhase(next: Phase): void {
  phase = next;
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
  spawner = new Spawner(random);
  score = new ScoreModel(T);
  meshes = new Map();
  cloud = null;
  pointer = null;
  hp = T.coreHp;
  elapsed = 0;
  fields.reset(env);
  fields.modifier = modKind();
  addCore(world, T.coreRadius);
  world.on('begin-contact', onContact);
}

function start(): void {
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
  reset();
  setPhase('menu');
}

function gameOver(): void {
  cloud = null;
  pointer = null;
  const e = envKind();
  const previous = settings.highScores[e] ?? 0;
  // ?env= and ?seed= runs are previews; they do not touch the saved bests.
  const isBest = override.env === null && seed === undefined && !demo && submitScore(settings, e, score.score);
  phase = 'over';
  document.body.dataset.phase = 'over';
  hud.visible = false;
  overlays.show('over', {
    score: score.score,
    isBest,
    best: Math.max(previous, settings.highScores[e] ?? 0),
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
  view.core.scaling.setAll(1.35);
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
  if (kind !== 'fizzle') hud.flash(calm() ? 0.35 : 1);
}
const rot = (v: Vec, a: number): Vec => ({ x: v.x * Math.cos(a) - v.y * Math.sin(a), y: v.x * Math.sin(a) + v.y * Math.cos(a) });

function fractures(): void {
  for (const [body, data] of shapes()) {
    const imp = data.pendingFracture;
    if (!imp) continue;
    data.pendingFracture = null;
    const angle = body.getAngle();
    const res = fractureRules.fracture(data.spec, data.generation, rot(imp, -angle), data.maxDepth);
    if (res.fragments.length === 0 && res.dust.length === 0) continue;
    const pos = body.getPosition();
    const vel = body.getLinearVelocity();
    const w = body.getAngularVelocity();
    remove(body);
    if (phase === 'playing') score.onFracture();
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
  const heat = heatAt(T.heat, elapsed);
  const alive = shapes();
  for (const s of spawner.update(dt, heat, view.world, alive.length)) spawn(s.spec, s.position, s.velocity, s.angle, s.angularVelocity);

  if (cloud) {
    const c = cloud;
    const inside = alive.filter(([b, d]) => Math.hypot(b.getPosition().x - c.pos.x, b.getPosition().y - c.pos.y) < c.radius + d.spec.size * 0.6).length;
    c.charge.tick(dt, inside);
    const rMax = heatLerp(heat, T.cloudRMax, T.cloudRMaxHot, T.cloudRMaxOver);
    c.radius = T.cloudRMin + (rMax - T.cloudRMin) * c.charge.energy;
    const k = 1 - Math.exp(-dt / (T.lagBase + T.lagPerRadius * c.radius));
    c.pos = { x: c.pos.x + (c.target.x - c.pos.x) * k, y: c.pos.y + (c.target.y - c.pos.y) * k };
    if (c.charge.overpressured) release();
  }

  world.step(dt);
  fields.update(dt);
  fractures();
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
  fields.release(c.pos, c.charge.releaseEnergy(), c.charge.overpressured);
}

// ── Input ────────────────────────────────────────────────────────────────
const toWorld = (e: PointerEvent): Vec => view.toWorld(e.offsetX, e.offsetY, canvas.clientWidth, canvas.clientHeight);
let pointer: number | null = null;

function down(p: Vec): void {
  cloud = { pos: p, target: p, charge: new Charge(curve, T.tOverpressure, T.overpressurePenalty, T.drainRate), radius: T.cloudRMin };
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
window.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' && e.key !== 'p' && e.key !== 'P') return;
  if (phase === 'playing') pause();
  else if (phase === 'paused') resume();
});
// Switching tabs or apps pauses, as the Flutter app does on lifecycle pause.
document.addEventListener('visibilitychange', () => {
  if (document.hidden) pause();
});

const driver = demo
  ? new DemoDriver(
      {
        get phase() {
          return phase;
        },
        get world() {
          return view.world;
        },
        start,
        down: (p) => {
          if (phase === 'playing') down(p);
        },
        move: (p) => {
          if (cloud) cloud.target = p;
        },
        up: release,
      },
      gameRandom(seed === undefined ? undefined : seed + 1),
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
    end: () => phase === 'playing' && gameOver(),
  };
}

let acc = 0;
let firstFrame = true;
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
    const d = dataOf(body) as ShapeData;
    mesh.visibility = 1 - 0.3 * d.hitFlash;
  }
  view.core.scaling.setAll(Math.max(1, view.core.scaling.x - 0.02));
  view.setCloud(cloud?.pos ?? null, cloud?.radius ?? 0);
  hud.update(score.score, score.multiplier, score.combo, hp, T.coreHp, cloud ? cloud.charge.overpressureProgress : 0);
  view.scene.render();
  if (debug()) showFps(byId('fps'), engine.getFps());
  if (firstFrame) {
    firstFrame = false;
    (window as unknown as { __firstFrameMs: number }).__firstFrameMs = performance.now();
  }
});
