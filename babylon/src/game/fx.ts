// lib/game/fx/fx_system.dart + particles/arcs drawing + post_process.dart on Babylon.
// Events (explosion, fracture, arc, core hit) feed particles, arcs, shockwaves, shake and flashes;
// the simulation of those lives in rules/fx.ts, this file draws it:
//   particles, arcs and well rings: one additive quad buffer each, rewritten every frame;
//   post (med/high): scene → shockwave → bloom extract (½) → separable blur (¼) → composite
//   (scene + bloom + aberration + vignette + flash), the Flutter chain pass for pass.
import type { Camera } from '@babylonjs/core/Cameras/camera';
import { Constants } from '@babylonjs/core/Engines/constants';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { BoundingInfo } from '@babylonjs/core/Culling/boundingInfo';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { PostProcess } from '@babylonjs/core/PostProcesses/postProcess';
import type { Scene } from '@babylonjs/core/scene';
import { heatLerp } from '../rules/heat';
import { Arcs, FX_ROLES, Particles, PostState, ScreenShake, type FxRole } from '../rules/fx';
import type { GravityWell, ExplosionKind } from '../rules/modifier';
import type { ShapeKind } from '../rules/shapes';
import { tuning as T, type EnvironmentKind } from '../rules/tuning';
import type { Vec } from '../rules/vec';
import { registerShaders } from './shaders';

export type Quality = 'low' | 'med' | 'high';
type Palette = Record<FxRole | 'bg' | 'bgAlt', number>;

export const rgb = (argb: number): Color3 => new Color3(((argb >> 16) & 255) / 255, ((argb >> 8) & 255) / 255, (argb & 255) / 255);

const ROLE_FOR_KIND: Record<ExplosionKind, FxRole> = {
  pressure: 'glow',
  fizzle: 'hazard',
  implosion: 'secondary',
  magnet: 'accent',
  gravityWell: 'secondary',
  chainSpark: 'accent',
};

export const roleForShape = (k: ShapeKind): FxRole => (k === 'tri' ? 'primary' : k === 'square' ? 'secondary' : k === 'poly' ? 'accent' : 'glow');

/** A buffer of coloured quads (world meters, y down) drawn in one additive call. */
class QuadBatch {
  readonly mesh: Mesh;
  private readonly pos: Float32Array;
  private readonly col: Float32Array;
  private n = 0;

  constructor(name: string, scene: Scene, readonly capacity: number, group: number) {
    registerShaders();
    this.pos = new Float32Array(capacity * 12);
    this.col = new Float32Array(capacity * 16);
    const idx = new Uint32Array(capacity * 6);
    for (let i = 0; i < capacity; i++) idx.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3], i * 6);
    const vd = new VertexData();
    vd.positions = this.pos;
    vd.colors = this.col;
    vd.indices = idx;
    this.mesh = new Mesh(name, scene);
    vd.applyToMesh(this.mesh, true);
    const m = new ShaderMaterial(`${name}Mat`, scene, 'puffQuad', { attributes: ['position', 'color'], uniforms: ['viewProjection'] });
    m.alphaMode = Constants.ALPHA_ADD;
    m.backFaceCulling = false;
    m.disableDepthWrite = true;
    m.needAlphaBlending = () => true;
    this.mesh.material = m;
    this.mesh.hasVertexAlpha = true;
    this.mesh.alwaysSelectAsActiveMesh = true;
    this.mesh.isPickable = false;
    this.mesh.renderingGroupId = group;
    // Shrinking indexCount makes the sub-mesh non-global, and Babylon then wants its own bounds
    // (transparent sorting reads them). The quads can be anywhere on screen: one generous box.
    const bounds = new BoundingInfo(new Vector3(-100, -100, -1), new Vector3(100, 100, 1));
    this.mesh.setBoundingInfo(bounds);
    this.mesh.doNotSyncBoundingInfo = true;
    this.mesh.subMeshes[0].setBoundingInfo(bounds);
  }

  begin(): void {
    this.n = 0;
  }

  /** Corners in order around the quad, y down (flipped here). */
  quad(x0: number, y0: number, x1: number, y1: number, x2: number, y2: number, x3: number, y3: number, c: Color3, a: number): void {
    if (this.n >= this.capacity) return;
    const p = this.n * 12;
    const P = this.pos;
    P[p] = x0; P[p + 1] = -y0; P[p + 2] = 0;
    P[p + 3] = x1; P[p + 4] = -y1; P[p + 5] = 0;
    P[p + 6] = x2; P[p + 7] = -y2; P[p + 8] = 0;
    P[p + 9] = x3; P[p + 10] = -y3; P[p + 11] = 0;
    const q = this.n * 16;
    for (let k = 0; k < 16; k += 4) {
      this.col[q + k] = c.r;
      this.col[q + k + 1] = c.g;
      this.col[q + k + 2] = c.b;
      this.col[q + k + 3] = a;
    }
    this.n++;
  }

  /** A segment a→b of the given width. */
  line(ax: number, ay: number, bx: number, by: number, width: number, c: Color3, a: number): void {
    const dx = bx - ax;
    const dy = by - ay;
    const l = Math.hypot(dx, dy);
    if (l < 1e-6) return;
    // Extend by half the width at both ends, like a round cap would.
    const h = width / 2;
    const ux = (dx / l) * h;
    const uy = (dy / l) * h;
    const nx = -uy;
    const ny = ux;
    this.quad(ax - ux + nx, ay - uy + ny, bx + ux + nx, by + uy + ny, bx + ux - nx, by + uy - ny, ax - ux - nx, ay - uy - ny, c, a);
  }

  end(): void {
    const sub = this.mesh.subMeshes?.[0];
    this.mesh.isVisible = this.n > 0;
    if (!sub || this.n === 0) return;
    this.mesh.updateVerticesData(VertexBuffer.PositionKind, this.pos, false, false);
    this.mesh.updateVerticesData(VertexBuffer.ColorKind, this.col, false, false);
    sub.indexCount = this.n * 6;
  }
}

/** The Flutter post chain as Babylon post-processes on the camera; absent at low quality. */
class PostChain {
  private readonly passes: PostProcess[] = [];
  bloomIntensity = T.bloomIntensity;
  aberration = T.aberration;
  readonly vignette = 0.55;
  readonly shockWidth = 0.035;

  constructor(
    camera: Camera,
    quality: Exclude<Quality, 'low'>,
    msaa: boolean,
    state: PostState,
    toUv: (p: Vec) => Vec,
    worldHeight: () => number,
    flashColor: () => Color3,
  ) {
    registerShaders();
    const engine = camera.getEngine();
    const sampling = Constants.TEXTURE_BILINEAR_SAMPLINGMODE;
    const shock = new PostProcess('shock', 'puffShock', ['uSize', 'uCount', 'uRing0', 'uRing1', 'uRing2', 'uRing3', 'uWidth'], null, 1, camera, sampling, engine);
    if (msaa) shock.samples = 4;
    shock.onApply = (e) => {
      e.setFloat2('uSize', shock.width, shock.height);
      e.setFloat('uCount', state.shockwaves.length);
      for (let i = 0; i < 4; i++) {
        const s = state.shockwaves[i];
        if (!s) {
          e.setFloat4(`uRing${i}`, 0, 0, 0, 0);
          continue;
        }
        const uv = toUv(s.position);
        e.setFloat4(`uRing${i}`, uv.x, uv.y, s.radius / worldHeight(), s.strength);
      }
      e.setFloat('uWidth', this.shockWidth);
    };
    const extract = new PostProcess('extract', 'puffExtract', ['uThreshold', 'uKnee'], null, 0.5, camera, sampling, engine);
    extract.onApply = (e) => {
      e.setFloat('uThreshold', 0.42);
      e.setFloat('uKnee', 0.18);
    };
    this.passes.push(shock, extract);
    const iterations = quality === 'high' ? 2 : 1;
    for (let i = 0; i < iterations; i++) {
      for (const horizontal of [true, false]) {
        const blur = new PostProcess(`blur${i}${horizontal ? 'h' : 'v'}`, 'puffBlur', ['uDirection'], null, 0.25, camera, sampling, engine);
        blur.onApply = (e) => e.setFloat2('uDirection', horizontal ? 1 / blur.width : 0, horizontal ? 0 : 1 / blur.height);
        this.passes.push(blur);
      }
    }
    const composite = new PostProcess(
      'composite',
      'puffComposite',
      ['uBloomIntensity', 'uAberration', 'uVignette', 'uFlash', 'uFlashColor'],
      ['sceneSampler'],
      1,
      camera,
      sampling,
      engine,
    );
    composite.onApply = (e) => {
      e.setTextureFromPostProcessOutput('sceneSampler', shock);
      e.setFloat('uBloomIntensity', this.bloomIntensity);
      e.setFloat('uAberration', this.aberration);
      e.setFloat('uVignette', this.vignette);
      e.setFloat('uFlash', state.flash);
      e.setColor3('uFlashColor', flashColor());
    };
    this.passes.push(composite);
  }

  dispose(camera: Camera): void {
    for (const p of this.passes) p.dispose(camera);
    this.passes.length = 0;
  }
}

/** What the FX read from the game each frame. */
export interface FxFrame {
  heat: number;
  env: EnvironmentKind;
  gravityY: number;
  /** 1, or Tuning.calmIntensity with reduced flashes / reduced motion. */
  intensity: number;
  calm: boolean;
  /** Fast bodies leave spark trails. */
  bodies: { position: Vec; velocity: Vec; size: number; role: FxRole }[];
  wells: readonly GravityWell[];
}

export class Fx {
  readonly particles = new Particles(Math.random);
  readonly arcs = new Arcs();
  readonly shake = new ScreenShake(Math.random);
  readonly post = new PostState();
  /** Plasma background flash, decays quickly (background.dart). */
  bgFlash = 0;
  private echoes: { left: number; position: Vec; energy: number; scale: number }[] = [];
  private trailCursor = 0;
  private chain: PostChain | null = null;
  private readonly sparks: QuadBatch;
  private readonly lines: QuadBatch;
  private readonly colors = new Map<FxRole, Color3>();
  quality: Quality = 'med';

  constructor(
    scene: Scene,
    private readonly camera: Camera,
    palette: Palette,
    /** WebGL 2: the first post pass resolves the scene with 4× MSAA. */
    private readonly msaa: boolean,
    private readonly toUv: (p: Vec) => Vec,
    private readonly worldHeight: () => number,
  ) {
    this.sparks = new QuadBatch('particles', scene, this.particles.capacity, 2);
    this.lines = new QuadBatch('arcs', scene, 1200, 2);
    this.setPalette(palette);
  }

  setPalette(p: Palette): void {
    for (const r of FX_ROLES) this.colors.set(r, rgb(p[r]));
  }

  private color(r: FxRole): Color3 {
    return this.colors.get(r)!;
  }

  /** low: no post chain, half the particles; med: one blur pass; high: two and MSAA. */
  setQuality(q: Quality): void {
    this.quality = q;
    this.particles.density = q === 'low' ? 0.5 : 1;
    this.chain?.dispose(this.camera);
    this.chain = null;
    if (q !== 'low') {
      this.chain = new PostChain(this.camera, q, this.msaa, this.post, this.toUv, this.worldHeight, () => this.color(this.post.flashRole));
    }
  }

  /** Whether flashes show on the canvas (post chain) or need the DOM fallback. */
  get hasPost(): boolean {
    return this.chain !== null;
  }

  reset(): void {
    this.echoes = [];
    this.particles.clear();
    this.arcs.clear();
    this.shake.reset();
    this.post.clear();
    this.bgFlash = 0;
  }

  // ── Events (FxSystem.onExplosion / onFracture / onArc, PuffGame.onCoreHit) ──

  onExplosion(position: Vec, energy: number, kind: ExplosionKind, radius: number, f: Pick<FxFrame, 'heat' | 'intensity' | 'calm'>): void {
    const fizzle = kind === 'fizzle';
    const role = ROLE_FOR_KIND[kind];
    const heat = f.heat;
    const hot = Math.min(1, Math.max(0, heat));
    const more = heatLerp(heat, 1, T.fxParticlesHot, T.fxParticlesOver);
    this.particles.emit(position, {
      count: fizzle ? 14 : Math.round((18 + 70 * energy) * more),
      speed: fizzle ? 1.5 : (2.5 + 7 * energy) * heatLerp(heat, 1, T.fxParticleSpeedHot),
      life: fizzle ? 0.5 : 0.45 + 0.6 * energy,
      size: 0.05 + 0.05 * energy,
      role,
      jitter: 0.2 + 0.5 * energy,
    });
    if (kind === 'implosion') {
      this.particles.emit(position, { count: Math.round(30 * energy) + 8, speed: -3 - 4 * energy, life: 0.35, size: 0.04, role: 'glow', jitter: radius * 1.4 });
    }
    this.shake.addTrauma((fizzle ? 0.15 : (0.22 + 0.55 * energy) * heatLerp(heat, 1, T.fxShakeHot)) * f.intensity);
    const zoomFrom = 0.55 - T.fxThresholdDrop * hot;
    if (!fizzle && energy > zoomFrom && !f.calm) this.shake.addZoomPulse(0.025 + 0.07 * (energy - zoomFrom));
    if (!fizzle && energy > 0.12) {
      const scale = heatLerp(heat, 1, T.fxShockwaveHot);
      this.post.addShockwave(position, energy, scale);
      if (energy * heat > T.fxEchoThreshold) this.echoes.push({ left: T.fxEchoDelay, position: { ...position }, energy: energy * 0.7, scale });
      this.post.addFlash((0.05 + 0.18 * energy) * heatLerp(heat, 1, T.fxFlashHot) * f.intensity, role);
    }
  }

  onFracture(position: Vec, velocity: Vec, kind: ShapeKind, fragments: number, dust: readonly Vec[], intensity: number): void {
    const role = roleForShape(kind);
    this.particles.emit(position, { velocity: { x: velocity.x * 0.5, y: velocity.y * 0.5 }, count: 6 + 2 * fragments, speed: 1.8, life: 0.5, size: 0.045, role, jitter: 0.15 });
    for (const d of dust) {
      this.particles.emit(d, { velocity: { x: velocity.x * 0.7, y: velocity.y * 0.7 }, count: 5, speed: 1.2, life: 0.7, size: 0.05, role, jitter: 0.05 });
    }
    this.shake.addTrauma(0.06 * intensity);
  }

  onArc(points: readonly Vec[], energy: number, env: EnvironmentKind, intensity: number): void {
    this.arcs.add(points, energy);
    for (const p of points.slice(1)) this.particles.emit(p, { count: 6, speed: 1.5, life: 0.35, size: 0.035, role: 'accent', jitter: 0.1 });
    this.shake.addTrauma((0.08 + 0.1 * energy) * intensity);
    if (env === 'plasma') this.bgFlash = Math.max(this.bgFlash, (0.6 + 0.4 * energy) * intensity);
  }

  onCoreHit(intensity: number): void {
    this.shake.addTrauma(0.35 * intensity);
    this.post.addFlash(0.25 * intensity, 'hazard');
  }

  // ── Per step ──

  update(dt: number, f: FxFrame): void {
    this.shake.update(dt);
    this.post.update(dt);
    this.particles.update(dt, f.gravityY);
    this.arcs.update(dt);
    this.bgFlash = Math.max(0, this.bgFlash - dt * 4);
    if (this.chain) {
      this.chain.bloomIntensity = heatLerp(f.heat, T.bloomIntensity, T.bloomIntensityHot, T.bloomIntensityOver);
      this.chain.aberration = heatLerp(f.heat, T.aberration, T.aberrationHot, T.aberrationOver) * f.intensity;
    }
    for (let i = this.echoes.length - 1; i >= 0; i--) {
      const e = this.echoes[i];
      e.left -= dt;
      if (e.left > 0) continue;
      this.echoes.splice(i, 1);
      this.post.addShockwave(e.position, e.energy, e.scale);
    }
    // Spark trails on fast bodies; round-robin so the cost stays bounded.
    const list = f.bodies;
    if (list.length > 0) {
      const budget = Math.min(list.length, 24);
      for (let i = 0; i < budget; i++) {
        const b = list[(this.trailCursor + i) % list.length];
        const speed = Math.hypot(b.velocity.x, b.velocity.y);
        if (speed > T.sparkTrailSpeed) {
          this.particles.emit(b.position, {
            velocity: { x: b.velocity.x * 0.15, y: b.velocity.y * 0.15 },
            count: 1,
            speed: 0.4,
            life: 0.25 + 0.05 * speed,
            size: 0.03 + 0.004 * speed,
            role: b.role,
            jitter: b.size * 0.8,
          });
        }
      }
      this.trailCursor = (this.trailCursor + budget) % list.length;
    }
  }

  // ── Drawing, once per rendered frame ──

  draw(wells: readonly GravityWell[], time: number): void {
    const P = this.particles;
    const s = this.sparks;
    s.begin();
    for (let i = 0; i < P.count; i++) {
      const t = Math.min(1, Math.max(0, P.life[i] / P.maxLife[i]));
      const h = P.size[i] * (0.5 + 0.5 * t);
      const vx = P.vx[i];
      const vy = P.vy[i];
      const speed = Math.hypot(vx, vy);
      const stretch = 1 + Math.min(speed * 0.25, 2.5);
      const ux = speed > 1e-4 ? vx / speed : 1;
      const uy = speed > 1e-4 ? vy / speed : 0;
      const ax = ux * h * stretch;
      const ay = uy * h * stretch;
      const bx = -uy * h;
      const by = ux * h;
      const x = P.x[i];
      const y = P.y[i];
      s.quad(x - ax - bx, y - ay - by, x + ax - bx, y + ay - by, x + ax + bx, y + ay + by, x - ax + bx, y - ay + by, this.color(FX_ROLES[P.role[i]]), t * t);
    }
    s.end();

    const l = this.lines;
    l.begin();
    const glow = this.color('glow');
    const secondary = this.color('secondary');
    for (const arc of this.arcs.list) {
      const t = Math.min(1, Math.max(0, arc.life / arc.maxLife));
      const path = jaggedPath(arc.points, arc.energy);
      const coreA = (0.6 + 0.4 * Math.random()) * t;
      for (let i = 0; i + 1 < path.length; i++) {
        const a = path[i];
        const b = path[i + 1];
        l.line(a.x, a.y, b.x, b.y, 0.16 + 0.1 * arc.energy, secondary, 0.35 * t);
        l.line(a.x, a.y, b.x, b.y, 0.04 + 0.03 * arc.energy, glow, coreA);
      }
    }
    // Gravity wells: the Flutter app shows none; a faint ring that tightens as the well fades
    // tells the player where bodies are being pulled (web addition, PORT.md deviation 11).
    for (const w of wells) {
      const life = w.life;
      const r = w.radius * (0.35 + 0.65 * life) * (1 + 0.04 * Math.sin(time * 9));
      const n = 40;
      for (let i = 0; i < n; i++) {
        const a0 = (i / n) * Math.PI * 2 + time * 0.8;
        const a1 = ((i + 1) / n) * Math.PI * 2 + time * 0.8;
        const p0 = { x: w.position.x + Math.cos(a0) * r, y: w.position.y + Math.sin(a0) * r };
        const p1 = { x: w.position.x + Math.cos(a1) * r, y: w.position.y + Math.sin(a1) * r };
        l.line(p0.x, p0.y, p1.x, p1.y, 0.05, secondary, 0.35 * life * (i % 2 === 0 ? 1 : 0.4));
      }
    }
    l.end();
  }
}

/** arcs.dart render: each segment subdivided with a sine envelope of random sideways jitter. */
function jaggedPath(points: readonly Vec[], energy: number): Vec[] {
  const out: Vec[] = [];
  for (let i = 0; i + 1 < points.length; i++) {
    const a = points[i];
    const b = points[i + 1];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy);
    if (len < 1e-6) continue;
    const nx = -dy / len;
    const ny = dx / len;
    const segments = Math.max(3, Math.round(len * 3));
    if (out.length === 0) out.push({ ...a });
    for (let s = 1; s < segments; s++) {
      const f = s / segments;
      const amp = 0.12 * Math.sin(f * Math.PI) * (0.5 + energy);
      const o = (Math.random() * 2 - 1) * amp;
      out.push({ x: a.x + dx * f + nx * o, y: a.y + dy * f + ny * o });
    }
    out.push({ ...b });
  }
  return out;
}
