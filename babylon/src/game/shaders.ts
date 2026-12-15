// The Flutter fragment shaders (shaders/*.frag) as Babylon GLSL. Bodies are line-for-line ports;
// only the plumbing differs: FlutterFragCoord → a varying in world meters (y down) or vUV, and the
// post passes read Babylon's textureSampler. Registered once in Effect.ShadersStore.
import { Effect } from '@babylonjs/core/Materials/effect';

const COMMON = /* glsl */ `
float puffHash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
vec2 puffHash2(vec2 p) { return vec2(puffHash(p), puffHash(p + vec2(37.2, 11.7))); }
float puffNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = puffHash(i);
  float b = puffHash(i + vec2(1.0, 0.0));
  float c = puffHash(i + vec2(0.0, 1.0));
  float d = puffHash(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
float puffFbm(vec2 p) {
  float v = 0.0;
  float amp = 0.5;
  for (int i = 0; i < 4; i++) {
    v += amp * puffNoise(p);
    p = p * 2.03 + vec2(17.1, 9.7);
    amp *= 0.5;
  }
  return v;
}
`;

/** Meshes in the world: vWorld is the fragment position in meters with y down (Forge2D frame). */
const WORLD_VERTEX = /* glsl */ `
precision highp float;
attribute vec3 position;
uniform mat4 world;
uniform mat4 viewProjection;
varying vec2 vWorld;
varying vec2 vLocal;
void main() {
  vec4 w = world * vec4(position, 1.0);
  vWorld = vec2(w.x, -w.y);
  vLocal = vec2(position.x, -position.y);
  gl_Position = viewProjection * w;
}
`;

const BACKGROUND = /* glsl */ `
precision highp float;
varying vec2 vWorld;
uniform vec2 uOrigin;
uniform vec2 uSize;
uniform float uTime;
uniform float uEnv;
uniform float uFlash;
uniform float uWind;
uniform vec4 uRipple0;
uniform vec4 uRipple1;
uniform vec4 uRipple2;
uniform vec3 uBg;
uniform vec3 uBgAlt;
uniform vec3 uPrimary;
uniform vec3 uSecondary;
${COMMON}
vec3 puffRipple(vec2 q, vec4 ring) {
  vec2 delta = q - ring.xy;
  float d = max(length(delta), 1e-4);
  float offset = d - ring.z;
  float envelope = exp(-offset * offset * 420.0) * ring.w / (0.6 + ring.z);
  float wave = sin(offset * 150.0) * envelope;
  return vec3(wave, delta * (wave / d));
}
void main() {
  vec2 uv = (vWorld - uOrigin) / uSize;
  float aspect = uSize.x / uSize.y;
  vec2 q = vec2(uv.x * aspect, uv.y);
  vec3 col = mix(uBgAlt, uBg, smoothstep(0.0, 1.0, uv.y * 0.8 + 0.1));
  float env = uEnv;
  if (env < 0.5) {
    vec2 drift = vec2(uTime * 0.006, uTime * 0.003);
    float band = smoothstep(0.55, 0.0, abs(q.y - 0.45 - 0.16 * sin(q.x * 1.3 + 0.6)));
    float neb = puffFbm(q * 1.7 + drift);
    float grain = puffFbm(q * 3.6 - drift * 2.0 + 9.4);
    col += mix(uSecondary, uPrimary, grain) * pow(smoothstep(0.25, 0.85, neb * 0.7 + grain * 0.4), 1.8) * band * 0.34;
    for (int layer = 0; layer < 3; layer++) {
      float fl = float(layer);
      vec2 g = q * (30.0 + fl * 34.0) + vec2(uTime * (0.30 - 0.09 * fl) + fl * 7.3, fl * 4.1);
      vec2 cell = floor(g);
      float h = puffHash(cell);
      float seed = smoothstep(0.945, 1.0, h);
      if (seed > 0.0) {
        vec2 f = fract(g) - 0.5 - (puffHash2(cell + 5.7) - 0.5) * 0.7;
        float r = length(f);
        float twinkle = 0.55 + 0.45 * sin(uTime * (1.3 + seed * 3.5) + h * 60.0);
        float star = smoothstep(0.12, 0.0, r) + smoothstep(0.4, 0.0, r) * 0.18;
        float spike = smoothstep(0.34, 0.0, abs(f.x)) * smoothstep(0.08, 0.0, abs(f.y))
                    + smoothstep(0.34, 0.0, abs(f.y)) * smoothstep(0.08, 0.0, abs(f.x));
        spike *= smoothstep(0.55, 1.0, seed) * 0.4;
        col += mix(uPrimary, uSecondary, seed) * (star + spike) * twinkle * (0.95 - 0.22 * fl);
      }
    }
    float cycle = uTime / 9.0;
    vec2 mseed = puffHash2(vec2(floor(cycle), 3.0));
    float ph = fract(cycle);
    vec2 dir = normalize(vec2(1.0, 0.45 + mseed.y * 0.4));
    vec2 rel = q - (vec2(-0.4 + mseed.x * 0.6, -0.15) + dir * ph * 2.4);
    float along = dot(rel, dir);
    float perp = abs(dot(rel, vec2(-dir.y, dir.x)));
    float trail = exp(-perp * 110.0) * smoothstep(0.5, 0.0, -along) * step(along, 0.0) + smoothstep(0.035, 0.0, length(rel));
    col += mix(uPrimary, uSecondary, 0.3) * trail * step(0.5, mseed.y) * smoothstep(0.0, 0.08, ph) * smoothstep(1.0, 0.8, ph) * 0.8;
  } else if (env < 1.5) {
    vec2 flow = vec2(uTime * 0.05 + uWind * 0.08, uTime * 0.01);
    float h1 = puffFbm(vec2(q.x * 1.5, q.y * 3.2) + flow);
    float h2 = puffFbm(vec2(q.x * 3.4, q.y * 6.4) - flow * 1.7 + 12.0);
    col += mix(uPrimary, uSecondary, h2) * smoothstep(0.34, 0.86, h1 * 0.75 + h2 * 0.4) * 0.22;
    float sy = q.y * 15.0;
    float row = floor(sy);
    float rh = puffHash(vec2(row, 7.0));
    float rh2 = puffHash(vec2(row, 19.0));
    float profile = smoothstep(0.04 + rh2 * 0.04, 0.0, abs(fract(sy) - 0.5 - (rh - 0.5) * 0.7));
    float slide = q.x * (1.1 + rh) - uTime * (0.25 + rh2 * 0.5) - uWind * 0.6 + rh * 13.0;
    float gust = pow(smoothstep(0.5, 1.0, puffNoise(vec2(slide * 2.0, row * 3.7))), 2.5);
    col += mix(uPrimary, uSecondary, 0.2) * profile * gust * 0.20;
    for (int layer = 0; layer < 2; layer++) {
      float fl = float(layer);
      vec2 g = q * (11.0 + fl * 15.0) + vec2(uTime * (0.5 + 0.55 * fl) + uWind * (1.2 + fl), -uTime * (0.10 + 0.06 * fl) + fl * 6.0);
      vec2 cell = floor(g);
      float h = puffHash(cell);
      float on = smoothstep(0.9, 0.98, h);
      if (on > 0.0) {
        vec2 f = fract(g) - 0.5 - (puffHash2(cell + 2.3) - 0.5) * 0.7;
        f.y += 0.08 * sin(uTime * (0.8 + h * 2.0) + h * 30.0);
        float r = length(f);
        float mote = smoothstep(0.08, 0.0, r) + smoothstep(0.22, 0.0, r) * 0.15;
        col += mix(uSecondary, uPrimary, h) * mote * on * (0.55 - 0.2 * fl);
      }
    }
  } else if (env < 2.5) {
    float depth = uv.y;
    vec3 rings = puffRipple(q, uRipple0) + puffRipple(q, uRipple1) + puffRipple(q, uRipple2);
    vec2 w = q + rings.yz * 0.012 + vec2(sin(q.y * 9.0 + uTime * 0.7) * 0.02, sin(q.x * 7.0 - uTime * 0.5) * 0.015);
    float c1 = sin(w.x * 41.0 + uTime * 1.1) * sin(w.y * 33.0 - uTime * 0.9);
    float c2 = sin((w.x + w.y) * 29.0 - uTime * 0.8) * sin((w.x - w.y) * 47.0 + uTime * 0.6);
    float caustic = pow(smoothstep(0.25, 0.95, (c1 + c2) * 0.5), 2.5) * (0.4 + 0.6 * puffNoise(w * 4.0 + vec2(0.0, uTime * 0.2)));
    col += uPrimary * caustic * mix(0.8, 0.08, smoothstep(0.0, 0.9, depth));
    col += mix(uPrimary, uSecondary, 0.4) * smoothstep(0.3, 0.0, depth) * 0.09;
    float shaft = puffNoise(vec2((q.x + depth * 0.45) * 9.0, uTime * 0.1));
    col += mix(uPrimary, uSecondary, 0.3) * pow(smoothstep(0.5, 1.0, shaft), 2.0) * smoothstep(1.05, 0.1, depth) * 0.14;
    for (int layer = 0; layer < 2; layer++) {
      float fl = float(layer);
      vec2 g = q * (6.5 + fl * 9.0) + vec2(fl * 11.0, uTime * (0.9 + 0.5 * fl));
      vec2 cell = floor(g);
      float h = puffHash(cell);
      float on = smoothstep(0.85, 0.94, h);
      if (on > 0.0) {
        vec2 f = fract(g) - 0.5 - (puffHash2(cell + 4.1) - 0.5) * 0.7;
        f.x += 0.09 * sin(uTime * (1.2 + h * 2.5) + h * 25.0);
        float r = length(f);
        float rad = 0.05 + 0.06 * h;
        float ring = smoothstep(rad, rad * 0.7, r) * smoothstep(rad * 0.45, rad * 0.7, r);
        float halo = smoothstep(rad * 2.0, 0.0, r) * 0.2;
        col += mix(uPrimary, uSecondary, 0.25) * (ring * 0.4 + halo) * on * (0.7 - 0.25 * fl);
      }
    }
    col += mix(uPrimary, uSecondary, 0.35) * rings.x * 0.10;
    col = mix(col, uBg * 0.75, smoothstep(0.35, 1.0, depth) * 0.4);
  } else {
    float n = puffFbm(q * 4.0 + vec2(uTime * 0.6, -uTime * 0.4));
    float veins = pow(1.0 - abs(n * 2.0 - 1.0), 6.0);
    col += uPrimary * veins * 0.22 + uSecondary * n * 0.05;
    col += uPrimary * uFlash * 0.35;
  }
  float vig = 1.0 - 0.35 * smoothstep(0.3, 1.1, length((uv - 0.5) * vec2(1.0, 1.4)) * 1.5);
  gl_FragColor = vec4(col * vig, 1.0);
}
`;

/** The cloud quad spans ±1.15 in local units (scaled by the radius); vLocal is already p / radius. */
const CLOUD = /* glsl */ `
precision highp float;
varying vec2 vLocal;
uniform float uEnergy;
uniform float uTime;
uniform float uOverpressure;
uniform float uDrain;
uniform vec3 uColor;
uniform vec3 uAccent;
uniform vec3 uHazard;
${COMMON}
void main() {
  vec2 p = vLocal;
  float r = length(p);
  if (r > 1.15) discard;
  float a = atan(p.y, p.x);
  float swirlSpeed = 0.6 + 1.8 * uEnergy;
  float n = puffFbm(vec2(a * 1.6 + uTime * 0.5, r * 3.2 - uTime * swirlSpeed));
  float n2 = puffFbm(p * 2.5 + vec2(uTime * 0.35, -uTime * 0.2));
  float noise = mix(n, n2, 0.5);
  float body = smoothstep(1.0, 0.45, r) * (0.30 + 0.45 * uEnergy);
  body *= 0.55 + 0.7 * noise;
  body += smoothstep(0.35, 0.0, r) * 0.25 * (0.6 + 0.4 * uEnergy);
  float rimSpeed = 4.0 + 16.0 * uEnergy;
  float rimPos = 0.90 + 0.04 * sin(uTime * rimSpeed) + 0.03 * (noise - 0.5);
  float rim = exp(-pow((r - rimPos) * 14.0, 2.0));
  rim *= 0.65 + 0.35 * sin(uTime * rimSpeed * 1.7 + a * 3.0);
  float flicker = 1.0;
  if (uOverpressure > 0.72) {
    float rate = 14.0 + 50.0 * uOverpressure;
    flicker = 0.35 + 0.65 * step(0.45, fract(uTime * rate + noise));
  }
  float drainJitter = 1.0 - uDrain * 0.35 * step(0.5, fract(uTime * 37.0 + noise * 3.0));
  vec3 rimColor = mix(uAccent, uHazard, smoothstep(0.6, 1.0, uOverpressure));
  vec3 col = uColor * body + rimColor * rim * flicker * (0.9 + 0.6 * uEnergy);
  float alpha = clamp(body * 0.9 + rim * flicker, 0.0, 1.0) * smoothstep(1.12, 0.98, r) * drainJitter;
  gl_FragColor = vec4(col * alpha, alpha);
}
`;

/** Particles, arcs and rings: coloured quads in one buffer, blended additively. */
const QUAD_VERTEX = /* glsl */ `
precision highp float;
attribute vec3 position;
attribute vec4 color;
uniform mat4 viewProjection;
varying vec4 vColor;
void main() {
  vColor = color;
  gl_Position = viewProjection * vec4(position, 1.0);
}
`;

const QUAD = /* glsl */ `
precision highp float;
varying vec4 vColor;
void main() { gl_FragColor = vColor; }
`;

// ── Post-process (Babylon: vUV has y up; the Flutter passes flip uv.y on GLES, we never need to) ──

const SHOCK = /* glsl */ `
precision highp float;
varying vec2 vUV;
uniform sampler2D textureSampler;
uniform vec2 uSize;
uniform float uCount;
uniform vec4 uRing0;
uniform vec4 uRing1;
uniform vec4 uRing2;
uniform vec4 uRing3;
uniform float uWidth;
vec2 ringOffset(vec4 ring, vec2 uv, float aspect) {
  vec2 d = uv - ring.xy;
  d.x *= aspect;
  float dist = length(d);
  float g = exp(-pow((dist - ring.z) / uWidth, 2.0));
  vec2 dir = dist > 1e-5 ? d / dist : vec2(0.0);
  dir.x /= aspect;
  return dir * g * ring.w;
}
void main() {
  vec2 uv = vUV;
  float aspect = uSize.x / uSize.y;
  vec2 offset = vec2(0.0);
  if (uCount > 0.5) offset += ringOffset(uRing0, uv, aspect);
  if (uCount > 1.5) offset += ringOffset(uRing1, uv, aspect);
  if (uCount > 2.5) offset += ringOffset(uRing2, uv, aspect);
  if (uCount > 3.5) offset += ringOffset(uRing3, uv, aspect);
  vec4 c = texture2D(textureSampler, clamp(uv + offset, vec2(0.0), vec2(1.0)));
  float glow = length(offset) * 18.0;
  gl_FragColor = vec4(c.rgb + glow * c.rgb, c.a);
}
`;

const EXTRACT = /* glsl */ `
precision highp float;
varying vec2 vUV;
uniform sampler2D textureSampler;
uniform float uThreshold;
uniform float uKnee;
void main() {
  vec4 c = texture2D(textureSampler, vUV);
  float lum = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
  float w = smoothstep(uThreshold - uKnee, uThreshold + uKnee, lum);
  gl_FragColor = vec4(c.rgb * w, c.a * w);
}
`;

const BLUR = /* glsl */ `
precision highp float;
varying vec2 vUV;
uniform sampler2D textureSampler;
uniform vec2 uDirection;
void main() {
  vec4 sum = texture2D(textureSampler, vUV) * 0.227027;
  vec2 d1 = uDirection * 1.384615;
  vec2 d2 = uDirection * 3.230769;
  sum += texture2D(textureSampler, vUV + d1) * 0.316216;
  sum += texture2D(textureSampler, vUV - d1) * 0.316216;
  sum += texture2D(textureSampler, vUV + d2) * 0.070270;
  sum += texture2D(textureSampler, vUV - d2) * 0.070270;
  gl_FragColor = sum;
}
`;

/** textureSampler is the blurred bloom; sceneSampler the (shockwaved) scene. */
const COMPOSITE = /* glsl */ `
precision highp float;
varying vec2 vUV;
uniform sampler2D textureSampler;
uniform sampler2D sceneSampler;
uniform float uBloomIntensity;
uniform float uAberration;
uniform float uVignette;
uniform float uFlash;
uniform vec3 uFlashColor;
void main() {
  vec2 uv = vUV;
  vec2 fromCenter = uv - 0.5;
  float edge = dot(fromCenter, fromCenter) * 4.0;
  vec2 shift = fromCenter * uAberration * edge;
  float r = texture2D(sceneSampler, uv + shift).r;
  vec4 mid = texture2D(sceneSampler, uv);
  float b = texture2D(sceneSampler, uv - shift).b;
  vec3 col = vec3(r, mid.g, b) + texture2D(textureSampler, uv).rgb * uBloomIntensity;
  float vig = 1.0 - smoothstep(0.35, 1.25, length(fromCenter) * 1.6);
  col *= mix(1.0, vig, uVignette);
  col += uFlashColor * uFlash;
  gl_FragColor = vec4(col, 1.0);
}
`;

let registered = false;

/** Adds the Puff shaders to Babylon's store; idempotent. */
export function registerShaders(): void {
  if (registered) return;
  registered = true;
  const s = Effect.ShadersStore;
  s.puffWorldVertexShader = WORLD_VERTEX;
  s.puffBackgroundFragmentShader = BACKGROUND;
  s.puffCloudFragmentShader = CLOUD;
  s.puffQuadVertexShader = QUAD_VERTEX;
  s.puffQuadFragmentShader = QUAD;
  s.puffShockFragmentShader = SHOCK;
  s.puffExtractFragmentShader = EXTRACT;
  s.puffBlurFragmentShader = BLUR;
  s.puffCompositeFragmentShader = COMPOSITE;
}
