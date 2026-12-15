// Babylon view of the world: orthographic camera in meters (Forge2D y down → mesh y = -y),
// neon outlines as thin triangle strips; the glow comes from the bloom pass in fx.ts.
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

export class PuffScene {
  readonly scene: Scene;
  readonly camera: FreeCamera;
  private readonly mats = new Map<string, StandardMaterial>();
  readonly cloud: Mesh;
  readonly core: Mesh;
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

    this.core = this.outline('core', ring(T.coreRadius), 0.06, 'hazard');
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
    for (const [key, m] of this.mats) m.emissiveColor = rgb(palette[key.split('/')[0] as Role]);
  }

  private material(role: Role, alpha = 1): StandardMaterial {
    const key = `${role}/${alpha}`;
    let m = this.mats.get(key);
    if (!m) {
      m = new StandardMaterial(key, this.scene);
      m.disableLighting = true;
      m.emissiveColor = rgb(this.palette[role]);
      m.alpha = alpha;
      m.backFaceCulling = false;
      this.mats.set(key, m);
    }
    return m;
  }

  private outline(name: string, points: readonly Vec[], width: number, role: Role): Mesh {
    const mesh = new Mesh(name, this.scene);
    strip(points, width).applyToMesh(mesh);
    mesh.material = this.material(role);
    mesh.renderingGroupId = 1;
    return mesh;
  }

  /** One mesh per body; metal shapes get the inset second outline as a child. */
  shapeMesh(spec: ShapeSpec): Mesh {
    const pts = spec.kind === 'circle' ? ring(spec.size, 28) : vertices(spec);
    const mesh = this.outline('shape', pts, T.strokeWidth, roleOf(spec));
    if (spec.material === 'metal') {
      const inner = this.outline('inner', pts.map((p) => ({ x: p.x * 0.62, y: p.y * 0.62 })), T.strokeWidth * 0.6, roleOf(spec));
      inner.material = this.material(roleOf(spec), 0.7);
      inner.parent = mesh;
    }
    return mesh;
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
