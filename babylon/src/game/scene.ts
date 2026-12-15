// Babylon view of the world: orthographic camera in meters (Forge2D y down → mesh y = -y),
// neon outlines as thin triangle strips over a faint fill (shape_body.dart), the core with its
// HP segments (core.dart); the glow comes from the bloom pass in fx.ts.
// Rendering groups: 0 background shader, 1 shapes and core, 2 particles and arcs, 3 the cloud.
import { Camera } from '@babylonjs/core/Cameras/camera';
import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { Constants } from '@babylonjs/core/Engines/constants';
import type { Engine } from '@babylonjs/core/Engines/engine';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { Vector2, Vector3, Vector4 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { Scene } from '@babylonjs/core/scene';
import type { WaterRipples } from '../rules/ripples';
import { vertices, type ShapeSpec } from '../rules/shapes';
import { tuning as T, type EnvironmentKind } from '../rules/tuning';
import type { Vec } from '../rules/vec';
import { PALETTES } from '../ui/generated/palette';
import { registerShaders } from './shaders';

export type Palette = (typeof PALETTES)[keyof typeof PALETTES];
type Role = 'primary' | 'secondary' | 'accent' | 'glow' | 'hazard';

export const rgb = (argb: number): Color3 => new Color3(((argb >> 16) & 255) / 255, ((argb >> 8) & 255) / 255, (argb & 255) / 255);

const roleOf = (s: ShapeSpec): Role =>
  s.kind === 'tri' ? 'primary' : s.kind === 'square' ? 'secondary' : s.kind === 'poly' ? 'accent' : 'glow';

/** Closed outline → a strip of quads [width] wide, centred on the path. */
function strip(points: readonly Vec[], width: number): VertexData {
  const pos: number[] = [];
  const idx: number[] = [];
  const n = points.length;
  for (let i = 0; i < n; i++) {
    const a = points[(i + n - 1) % n];
    const b = points[i];
    const c = points[(i + 1) % n];
    // Miter direction: average of the two edge normals.
    const n1 = norm(b.y - a.y, -(b.x - a.x));
    const n2 = norm(c.y - b.y, -(c.x - b.x));
    const m = norm(n1.x + n2.x, n1.y + n2.y);
    const k = width / 2 / Math.max(0.3, m.x * n2.x + m.y * n2.y);
    pos.push(b.x + m.x * k, -(b.y + m.y * k), 0, b.x - m.x * k, -(b.y - m.y * k), 0);
    const j = i * 2;
    const nj = ((i + 1) % n) * 2;
    idx.push(j, nj, j + 1, j + 1, nj, nj + 1);
  }
  const vd = new VertexData();
  vd.positions = pos;
  vd.indices = idx;
  return vd;
}

function norm(x: number, y: number): Vec {
  const l = Math.hypot(x, y) || 1;
  return { x: x / l, y: y / l };
}

/** An open polyline → a strip [width] wide (the core's HP arcs). */
function openStrip(points: readonly Vec[], width: number): VertexData {
  const pos: number[] = [];
  const idx: number[] = [];
  const n = points.length;
  for (let i = 0; i < n; i++) {
    const a = points[Math.max(0, i - 1)];
    const c = points[Math.min(n - 1, i + 1)];
    const d = norm(c.y - a.y, -(c.x - a.x));
    const b = points[i];
    pos.push(b.x + (d.x * width) / 2, -(b.y + (d.y * width) / 2), 0, b.x - (d.x * width) / 2, -(b.y - (d.y * width) / 2), 0);
    if (i < n - 1) idx.push(i * 2, i * 2 + 2, i * 2 + 1, i * 2 + 1, i * 2 + 2, i * 2 + 3);
  }
  const vd = new VertexData();
  vd.positions = pos;
  vd.indices = idx;
  return vd;
}

/** A convex outline → a triangle fan (the fill under the stroke). */
function fan(points: readonly Vec[]): VertexData {
  const pos: number[] = [];
  const idx: number[] = [];
  for (const p of points) pos.push(p.x, -p.y, 0);
  for (let i = 1; i < points.length - 1; i++) idx.push(0, i, i + 1);
  const vd = new VertexData();
  vd.positions = pos;
  vd.indices = idx;
  return vd;
}

/** Hit flash in a few steps, so the shared materials stay few (hitFlash decays in 0.25 s). */
const FLASH_STEPS = 5;
const flashLevel = (f: number): number => Math.round(Math.min(1, Math.max(0, f)) * FLASH_STEPS);

const lerp3 = (a: Color3, b: Color3, t: number): Color3 => Color3.Lerp(a, b, t);

const ring = (r: number, segments = 40): Vec[] =>
  Array.from({ length: segments }, (_, i) => ({ x: Math.cos((i / segments) * Math.PI * 2) * r, y: Math.sin((i / segments) * Math.PI * 2) * r }));

/** What the cloud shader shows (cloud.dart render). */
export interface CloudLook {
  pos: Vec;
  radius: number;
  energy: number;
  overpressure: number;
  drained: boolean;
  time: number;
  jitter: Vec;
}

const ENV_INDEX: Record<EnvironmentKind, number> = { vacuum: 0, air: 1, water: 2, plasma: 3 };

interface ShapeLook {
  role: Role;
  fill: Mesh;
  stroke: Mesh;
  level: number;
}

/** A cached material and how it takes its colour from the palette. */
interface Mat {
  mat: StandardMaterial;
  color: (p: Palette) => Color3;
}

export class PuffScene {
  readonly scene: Scene;
  readonly camera: FreeCamera;
  private readonly mats = new Map<string, Mat>();
  readonly cloud: Mesh;
  readonly core: TransformNode;
  private readonly coreFill: Mesh;
  private readonly coreRing: Mesh;
  private readonly coreSegments: Mesh[] = [];
  private readonly coreFillMat: StandardMaterial;
  private readonly coreRingMat: StandardMaterial;
  private readonly background: Mesh;
  private readonly bgMat: ShaderMaterial;
  private readonly cloudMat: ShaderMaterial;
  /** Visible world in meters (width fixed, height follows the screen), without shake or zoom. */
  world = { x: T.worldWidth, y: T.worldWidth * 2 };
  /** The camera this frame: centre (y down), angle and zoom from the screen shake. */
  private view = { x: 0, y: 0, angle: 0, zoom: 1 };

  constructor(engine: Engine, public palette: Palette) {
    registerShaders();
    const scene = new Scene(engine);
    this.scene = scene;
    const bg = rgb(palette.bg);
    scene.clearColor = new Color4(bg.r, bg.g, bg.b, 1);
    this.camera = new FreeCamera('cam', new Vector3(0, 0, -10), scene);
    this.camera.mode = Camera.ORTHOGRAPHIC_CAMERA;
    this.camera.setTarget(Vector3.Zero());

    this.background = new Mesh('background', scene);
    const quad = new VertexData();
    quad.positions = [-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0];
    quad.indices = [0, 1, 2, 0, 2, 3];
    quad.applyToMesh(this.background);
    this.bgMat = new ShaderMaterial('bgMat', scene, { vertex: 'puffWorld', fragment: 'puffBackground' }, {
      attributes: ['position'],
      uniforms: ['world', 'viewProjection', 'uOrigin', 'uSize', 'uTime', 'uEnv', 'uFlash', 'uWind', 'uRipple0', 'uRipple1', 'uRipple2', 'uBg', 'uBgAlt', 'uPrimary', 'uSecondary'],
    });
    this.bgMat.backFaceCulling = false;
    this.bgMat.disableDepthWrite = true;
    this.background.material = this.bgMat;
    this.background.renderingGroupId = 0;
    this.background.alwaysSelectAsActiveMesh = true;

    this.core = new TransformNode('core', scene);
    this.coreFill = new Mesh('coreFill', scene);
    fan(ring(1, 48)).applyToMesh(this.coreFill);
    this.coreFillMat = this.ownMaterial('coreFill');
    this.coreFill.material = this.coreFillMat;
    this.coreRing = new Mesh('coreRing', scene);
    strip(ring(T.coreRadius * 0.35, 32), 0.05).applyToMesh(this.coreRing);
    this.coreRingMat = this.ownMaterial('coreRing');
    this.coreRing.material = this.coreRingMat;
    // HP segments around the ring (core.dart): equal arcs with a 0.18 rad gap, the first at 12 o'clock.
    const max = T.coreHp;
    const gap = 0.18;
    const span = (2 * Math.PI - max * gap) / max;
    for (let i = 0; i < max; i++) {
      const start = -Math.PI / 2 + i * (span + gap);
      const pts = Array.from({ length: 13 }, (_, k) => {
        const a = start + (span * k) / 12;
        return { x: Math.cos(a) * T.coreRadius, y: Math.sin(a) * T.coreRadius };
      });
      const seg = new Mesh(`coreHp${i}`, scene);
      openStrip(pts, 0.06).applyToMesh(seg);
      this.coreSegments.push(seg);
    }
    for (const m of [this.coreFill, this.coreRing, ...this.coreSegments]) {
      m.parent = this.core;
      m.renderingGroupId = 1;
      m.alwaysSelectAsActiveMesh = true;
    }
    this.setCore(0, 0, max);
    this.cloud = new Mesh('cloud', scene);
    const c = new VertexData();
    c.positions = [-1.15, -1.15, 0, 1.15, -1.15, 0, 1.15, 1.15, 0, -1.15, 1.15, 0];
    c.indices = [0, 1, 2, 0, 2, 3];
    c.applyToMesh(this.cloud);
    this.cloudMat = new ShaderMaterial('cloudMat', scene, { vertex: 'puffWorld', fragment: 'puffCloud' }, {
      attributes: ['position'],
      uniforms: ['world', 'viewProjection', 'uEnergy', 'uTime', 'uOverpressure', 'uDrain', 'uColor', 'uAccent', 'uHazard'],
      needAlphaBlending: true,
    });
    this.cloudMat.alphaMode = Constants.ALPHA_PREMULTIPLIED;
    this.cloudMat.backFaceCulling = false;
    this.cloudMat.disableDepthWrite = true;
    this.cloud.material = this.cloudMat;
    this.cloud.renderingGroupId = 3;
    this.cloud.alwaysSelectAsActiveMesh = true;
    this.setCloud(null);
  }

  /** Switch colours in place (menu palette picker); meshes keep their materials. */
  setPalette(palette: Palette): void {
    this.palette = palette;
    const bg = rgb(palette.bg);
    this.scene.clearColor = new Color4(bg.r, bg.g, bg.b, 1);
    for (const m of this.mats.values()) m.mat.emissiveColor = m.color(palette);
  }

  private ownMaterial(name: string): StandardMaterial {
    const m = new StandardMaterial(name, this.scene);
    m.disableLighting = true;
    m.backFaceCulling = false;
    m.disableDepthWrite = true;
    return m;
  }

  private material(key: string, color: (p: Palette) => Color3, alpha: number): StandardMaterial {
    let m = this.mats.get(key);
    if (!m) {
      const mat = this.ownMaterial(key);
      mat.emissiveColor = color(this.palette);
      mat.alpha = alpha;
      m = { mat, color };
      this.mats.set(key, m);
    }
    return m.mat;
  }

  /** shape_body.dart render: stroke lerps to glow, fill alpha 0.10 + 0.5 × hit flash. */
  private strokeMat(role: Role, level: number): StandardMaterial {
    const t = level / FLASH_STEPS;
    return this.material(`stroke/${role}/${level}`, (p) => lerp3(rgb(p[role]), rgb(p.glow), t), 1);
  }

  private fillMat(role: Role, level: number): StandardMaterial {
    return this.material(`fill/${role}/${level}`, (p) => rgb(p[role]), 0.1 + (0.5 * level) / FLASH_STEPS);
  }

  /** One fill mesh per body with the outline (and the inset metal outline) as children. */
  shapeMesh(spec: ShapeSpec): Mesh {
    const role = roleOf(spec);
    const pts = spec.kind === 'circle' ? ring(spec.size, 28) : vertices(spec);
    const fill = new Mesh('shape', this.scene);
    fan(pts).applyToMesh(fill);
    fill.material = this.fillMat(role, 0);
    fill.renderingGroupId = 1;
    const stroke = new Mesh('outline', this.scene);
    strip(pts, T.strokeWidth).applyToMesh(stroke);
    stroke.material = this.strokeMat(role, 0);
    stroke.renderingGroupId = 1;
    stroke.parent = fill;
    if (spec.material === 'metal') {
      const inner = new Mesh('inner', this.scene);
      strip(pts.map((p) => ({ x: p.x * 0.62, y: p.y * 0.62 })), T.strokeWidth * 0.6).applyToMesh(inner);
      inner.material = this.material(`inner/${role}`, (p) => rgb(p[role]), 0.7);
      inner.renderingGroupId = 1;
      inner.parent = fill;
    }
    const look: ShapeLook = { role, fill, stroke, level: 0 };
    fill.metadata = look;
    return fill;
  }

  /** Per frame: the hit flash brightens the fill and whitens the outline. */
  setShapeFlash(mesh: Mesh, flash: number): void {
    const look = mesh.metadata as ShapeLook;
    const level = flashLevel(flash);
    if (level === look.level) return;
    look.level = level;
    look.fill.material = this.fillMat(look.role, level);
    look.stroke.material = this.strokeMat(look.role, level);
  }

  /** core.dart render: a pulsing disc, the inner ring and the HP segments; hazard red on a hit. */
  setCore(time: number, flash: number, hp: number): void {
    const p = this.palette;
    const r = T.coreRadius;
    const pulse = 0.5 + 0.5 * Math.sin(time * 2.2);
    const tint = lerp3(rgb(p.accent), rgb(p.hazard), flash);
    this.coreFill.scaling.setAll(r * (1.1 + 0.1 * pulse));
    this.coreFillMat.emissiveColor = tint;
    this.coreFillMat.alpha = 0.08 + 0.08 * pulse + 0.4 * flash;
    this.coreRingMat.emissiveColor = tint;
    const alive = this.material('core/alive', (q) => rgb(q.accent), 1);
    const lost = this.material('core/lost', (q) => rgb(q.hazard), 0.25);
    this.coreSegments.forEach((s, i) => (s.material = i < hp ? alive : lost));
  }

  place(mesh: Mesh, p: Vec, angle: number): void {
    mesh.position.set(p.x, -p.y, 0);
    mesh.rotation.z = -angle;
  }

  setCloud(c: CloudLook | null): void {
    this.cloud.setEnabled(c !== null);
    if (!c) return;
    this.cloud.position.set(c.pos.x + c.jitter.x, -(c.pos.y + c.jitter.y), 0);
    this.cloud.scaling.set(c.radius, c.radius, 1);
    const m = this.cloudMat;
    const p = this.palette;
    m.setFloat('uEnergy', c.energy);
    m.setFloat('uTime', c.time);
    m.setFloat('uOverpressure', c.overpressure);
    m.setFloat('uDrain', c.drained ? 1 : 0);
    m.setColor3('uColor', rgb(p.primary));
    m.setColor3('uAccent', rgb(p.glow));
    m.setColor3('uHazard', rgb(p.hazard));
  }

  /** background.dart: the environment shader over the visible rect (plus a meter for the shake). */
  setBackground(env: EnvironmentKind, time: number, flash: number, wind: number, ripples: WaterRipples): void {
    const w = (this.world.x / this.view.zoom) + 2;
    const h = (this.world.y / this.view.zoom) + 2;
    const left = this.view.x - w / 2;
    const top = this.view.y - h / 2;
    this.background.position.set(this.view.x, -this.view.y, 0);
    this.background.scaling.set(w, h, 1);
    const m = this.bgMat;
    const p = this.palette;
    m.setVector2('uOrigin', new Vector2(left, top));
    m.setVector2('uSize', new Vector2(w, h));
    m.setFloat('uTime', time);
    m.setFloat('uEnv', ENV_INDEX[env]);
    m.setFloat('uFlash', flash);
    m.setFloat('uWind', wind);
    for (let i = 0; i < 3; i++) {
      const r = ripples.at(i);
      // A ring in the shader's q space: both axes in rect heights.
      m.setVector4(`uRipple${i}`, r ? new Vector4((r.position.x - left) / h, (r.position.y - top) / h, r.radius / h, r.fade * r.strength) : new Vector4(0, 0, 0, 0));
    }
    m.setColor3('uBg', rgb(p.bg));
    m.setColor3('uBgAlt', rgb(p.bgAlt));
    m.setColor3('uPrimary', rgb(p.primary));
    m.setColor3('uSecondary', rgb(p.secondary));
  }

  /** Width is fixed at worldWidth meters; height follows the canvas. */
  fit(width: number, height: number): void {
    const w = T.worldWidth;
    this.world = { x: w, y: (w * height) / width };
    this.applyView();
  }

  /** Screen shake: offset in meters (y down), angle in radians, zoom < 1 shows more. */
  setShake(offset: Vec, angle: number, zoom: number): void {
    this.view = { x: offset.x, y: offset.y, angle, zoom };
    this.applyView();
  }

  private applyView(): void {
    const c = this.camera;
    const { x, y, angle, zoom } = this.view;
    const hw = this.world.x / 2 / zoom;
    const hh = this.world.y / 2 / zoom;
    c.orthoLeft = -hw;
    c.orthoRight = hw;
    c.orthoTop = hh;
    c.orthoBottom = -hh;
    c.position.set(x, -y, -10);
    c.upVector = new Vector3(-Math.sin(-angle), Math.cos(-angle), 0);
    c.setTarget(new Vector3(x, -y, 0));
  }

  /** World meters (y down) → post-process uv (y up), through this frame's camera. */
  toUv(p: Vec): Vec {
    const { x, y, angle, zoom } = this.view;
    const dx = p.x - x;
    const dy = p.y - y;
    // Undo the camera roll (the view turns by angle, the world by -angle on screen).
    const c = Math.cos(-angle);
    const s = Math.sin(-angle);
    const rx = dx * c - dy * s;
    const ry = dx * s + dy * c;
    return { x: 0.5 + (rx * zoom) / this.world.x, y: 0.5 - (ry * zoom) / this.world.y };
  }

  /** Visible height in meters this frame (the shockwave radius is measured in it). */
  get viewHeight(): number {
    return this.world.y / this.view.zoom;
  }

  /** Screen pixel → world meters (y down). Unlike Flame's globalToLocal it ignores the shake (≤ 0.35 m), so the cloud stays under the finger. */
  toWorld(px: number, py: number, width: number, height: number): Vec {
    return { x: (px / width - 0.5) * this.world.x, y: (py / height - 0.5) * this.world.y };
  }
}
