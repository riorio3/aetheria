import { WORLDS_NEW_GLSL } from './worldsNew';

export const FULLSCREEN_VERT_SHADER = `#version 300 es
precision highp float;

out vec2 vUv;

void main() {
  // Single full-screen triangle covering clip space [-1, 1]
  vec2 pos = vec2(
    (gl_VertexID == 1) ? 3.0 : -1.0,
    (gl_VertexID == 2) ? 3.0 : -1.0
  );
  vUv = pos * 0.5 + 0.5;
  gl_Position = vec4(pos, 0.0, 1.0);
}
`;

export const WORLD_FRAG_SHADER = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform vec2 uResolution;
uniform float uTime;
uniform int uWorldA;
uniform int uWorldB;
uniform float uBlend;
uniform vec2 uFeel;        // x: Calm..Intense, y: Slow..Hypnotic
uniform vec3 uLensWeights; // x: kaleido, y: hex Escher tile, z: prism facets
uniform vec4 uAudio;       // x: sub, y: mid, z: high, w: surge (2nd-order liquid smoothed)
uniform float uAudioPhase; // monotonically integrated audio color/harmonic flow (zero jitter!)
uniform vec3 uPalette[5];

// Interactive Touch/Pointer Energy Field
uniform vec2 uPointerPos;
uniform vec2 uPointerVel;
uniform float uPointerEnergy;
uniform vec2 uVortexPos;
uniform float uVortexCharge;
uniform vec4 uRipples[4]; // xy: uv, z: age, w: strength

// Precomputed Laser Lissajous polylines & 16-chunk AABBs (computed once/frame on CPU)
uniform vec4 uLissPts[80];      // xy: beam1 vertex, zw: beam2 vertex
uniform vec4 uLissBounds1[16];  // minX, minY, maxX, maxY (padded by halo radius)
uniform vec4 uLissBounds2[16];  // minX, minY, maxX, maxY (padded by halo radius)

const float PI = 3.14159265359;
const float TAU = 6.28318530718;

mat2 rot2(float a) {
  float c = cos(a), s = sin(a);
  return mat2(c, -s, s, c);
}

float safeAtan(vec2 v) {
  return (abs(v.x) + abs(v.y) > 1e-6) ? atan(v.y, v.x) : 0.0;
}

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

vec2 hash22(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}

float noise2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float fbm(vec2 p) {
  float v = 0.0;
  float amp = 0.5;
  mat2 m = mat2(0.80, -0.60, 0.60, 0.80);
  for (int i = 0; i < 4; i++) {
    v += amp * noise2(p);
    p = m * p * 2.04 + vec2(1.7, 9.2);
    amp *= 0.5;
  }
  return v;
}

vec3 samplePalette(float t) {
  float x = clamp(t, 0.0, 1.0) * 4.0;
  int idx = int(floor(x));
  float f = smoothstep(0.0, 1.0, fract(x));
  if (idx >= 4) return uPalette[4];
  if (idx == 0) return mix(uPalette[0], uPalette[1], f);
  if (idx == 1) return mix(uPalette[1], uPalette[2], f);
  if (idx == 2) return mix(uPalette[2], uPalette[3], f);
  return mix(uPalette[3], uPalette[4], f);
}

// ------------------------------------------------------------
// 0: VORTEX CONSTANTS (Log-polar Kluver harmonic spirals)
// ------------------------------------------------------------
vec3 worldVortex(vec2 p, float t, float detail, float sub, float mid, float high) {
  float r = length(p);
  float a = safeAtan(p);
  float logR = log(r + 0.055);

  float arms = floor(5.0 + detail * 6.0);
  float twist = 3.2 + detail * 3.8 + sub * 1.4;

  float w1 = sin(arms * a + logR * twist - t * 1.35);
  float w2 = cos((arms - 2.0) * a - logR * (twist * 0.72) + t * 0.92 + mid * 1.6);
  float w3 = sin(logR * (6.5 + detail * 5.0) - t * 1.8 + sin(a * 3.0 + t * 0.5) * 0.9);
  float field = clamp(0.5 + 0.5 * (w1 * 0.48 + w2 * 0.34 + w3 * 0.28), 0.0, 1.0);

  float ridge = pow(max(0.0, 1.0 - abs(w1 * 0.62 + w2 * 0.38)), 4.5);
  float centerGlow = exp(-r * (3.0 - sub * 0.7)) * (0.5 + sub * 0.45);
  float highlight = clamp(ridge * (0.55 + high * 0.55) + centerGlow * 0.55, 0.0, 1.0);
  // Strictly periodic polar harmonics eliminate any atan(-pi..pi) branch seam
  float phase = logR * 0.24 - t * 0.08 + field * 0.42 + 0.16 * sin(a * 2.0 - t * 0.25);

  return vec3(clamp(pow(field, 1.35) * 0.85 + ridge * 0.42 + centerGlow * 0.28, 0.0, 1.0), highlight, phase);
}

// ------------------------------------------------------------
// 1: LIQUID CYMATICS (Chladni standing-wave nodal interference)
// ------------------------------------------------------------
vec3 worldCymatics(vec2 p, float t, float detail, float sub, float mid, float high) {
  vec2 q = p * (1.28 + detail * 0.65 - sub * 0.14);
  q = rot2(t * 0.11) * q;

  float morph = 0.5 + 0.5 * sin(t * 0.34 + mid * 0.8);
  float n1 = 3.0 + floor(detail * 3.0);
  float m1 = n1 + 2.0;
  float n2 = n1 + 1.0;
  float m2 = m1 + 2.0;

  // Fluid surface refraction warp
  vec2 w = vec2(
    sin(q.y * 3.0 + t * 0.9),
    cos(q.x * 3.0 - t * 0.8)
  ) * (0.09 + mid * 0.08);
  vec2 qp = q + w;

  float c1 = cos(n1 * PI * qp.x * 0.5) * cos(m1 * PI * qp.y * 0.5)
           - cos(m1 * PI * qp.x * 0.5) * cos(n1 * PI * qp.y * 0.5);
  float c2 = cos(n2 * PI * qp.x * 0.5) * cos(m2 * PI * qp.y * 0.5)
           - cos(m2 * PI * qp.x * 0.5) * cos(n2 * PI * qp.y * 0.5);
  float ch = mix(c1, c2, smoothstep(0.15, 0.85, morph));

  float radial = sin(length(qp) * (9.0 + detail * 6.0) - t * 2.2 - sub * 3.0);
  float nodal = exp(-abs(ch) * (5.5 + detail * 4.5));
  float caustic = pow(clamp(1.0 - abs(ch + radial * 0.22), 0.0, 1.0), 5.0);

  float field = clamp(0.18 + 0.58 * nodal + 0.24 * (0.5 + 0.5 * radial) * (0.4 + 0.6 * nodal), 0.0, 1.0);
  float highlight = clamp(caustic * (0.55 + high * 0.65) + nodal * sub * 0.35, 0.0, 1.0);
  float phase = fract(0.5 + ch * 0.34 + length(p) * 0.25 - t * 0.06);

  return vec3(field, highlight, phase);
}

// ------------------------------------------------------------
// 2: SACRED MANDALA (Multi-fold dihedral crystal rosette)
// ------------------------------------------------------------
vec3 worldMandala(vec2 p, float t, float detail, float sub, float mid, float high) {
  float r = length(p);
  float a = safeAtan(p) + t * 0.12;

  float folds = 6.0 + floor(detail * 6.0);
  float sector = TAU / folds;
  float fa = abs(mod(a + sector * 0.5, sector) - sector * 0.5);

  vec2 fp = vec2(cos(fa), sin(fa)) * r;

  float acc = 0.0;
  float edge = 0.0;
  vec2 z = fp * (1.38 - sub * 0.14);
  for (int i = 0; i < 4; i++) {
    float fi = float(i);
    z = abs(z) - vec2(0.34 + 0.05 * sin(t * 0.45 + fi), 0.24 + 0.04 * cos(t * 0.38 + fi));
    z = rot2(0.46 + 0.15 * sin(t * 0.28 + fi * 1.1) + mid * 0.14) * z;
    float dRing = abs(length(z) - (0.28 + 0.04 * sin(t + fi * 1.7)));
    float dArc = abs(z.x * 0.8 + z.y * 0.6);
    float d = min(dRing, dArc);
    edge += exp(-d * (28.0 + detail * 14.0)) * (0.58 / (1.0 + fi * 0.42));
    float ringWave = pow(max(0.0, cos(length(z) * 14.0 - t * 1.1 + fi)), 3.0);
    acc += ringWave * 0.24;
  }

  float petal = pow(max(0.0, cos(r * 9.0 - t * 1.0 + cos(fa * folds) * 1.5)), 3.5);
  float radialFade = smoothstep(1.65, 0.15, r);
  float rawField = (acc * 0.42 + edge * 0.68 + petal * 0.22) * (0.35 + 0.65 * radialFade);
  float field = clamp(pow(rawField, 1.35), 0.0, 1.0);
  float highlight = clamp(pow(edge, 1.25) * (0.52 + high * 0.5) + exp(-r * 4.2) * (0.22 + sub * 0.3), 0.0, 1.0);
  float phase = r * 0.48 + acc * 0.55 - t * 0.06;

  return vec3(field, highlight, phase);
}

// ------------------------------------------------------------
// 3: NEBULA DRIFT (3-layer domain-warped cosmic aurora clouds)
// ------------------------------------------------------------
vec3 worldNebula(vec2 p, float t, float detail, float sub, float mid, float high) {
  vec2 uv = p * (1.25 + detail * 0.75);
  uv = rot2(t * 0.05) * uv;

  vec2 q = vec2(
    fbm(uv + vec2(0.0, t * 0.14)),
    fbm(uv + vec2(5.2, 1.3 - t * 0.12))
  );
  vec2 r = vec2(
    fbm(uv + 2.4 * q + vec2(1.7 + t * 0.11, 9.2)),
    fbm(uv + 2.4 * q + vec2(8.3, 2.8 - t * 0.09))
  );
  float f = fbm(uv + (2.1 + mid * 0.6) * r);

  // Velvety dark space pockets + luminous silk curtains
  float silk = smoothstep(0.18, 0.92, f * f * 1.45 + 0.35 * f);
  float veil = pow(clamp(length(r - 0.5) * 1.35, 0.0, 1.0), 1.6);

  // Subtle high-frequency starlight shimmer
  vec2 starGrid = floor(p * 34.0);
  vec2 starF = fract(p * 34.0) - 0.5;
  vec2 rnd = hash22(starGrid);
  float starDist = length(starF - (rnd - 0.5) * 0.55);
  float twinkle = 0.5 + 0.5 * sin(t * (2.5 + rnd.x * 4.0) + rnd.y * TAU);
  float stars = smoothstep(0.12, 0.0, starDist) * step(0.84, rnd.x) * (0.45 + 0.55 * twinkle) * (0.55 + high * 0.9);

  float field = clamp(silk * 0.76 + veil * 0.28 + sub * 0.12 * silk, 0.0, 1.0);
  float highlight = clamp(pow(silk, 3.2) * 0.65 + stars, 0.0, 1.0);
  float phase = fract(q.x * 0.55 + r.y * 0.55 + f * 0.35 + t * 0.03);

  return vec3(field, highlight, phase);
}

// ------------------------------------------------------------
// 4: HYPERSPACE WARP (Lightweight 3D raymarched light tunnel)
// ------------------------------------------------------------
vec3 worldHyperspace(vec2 p, float t, float detail, float sub, float mid, float high) {
  vec3 ro = vec3(0.0, 0.0, t * (2.4 + detail * 1.3));
  vec3 rd = normalize(vec3(p, 1.18 - sub * 0.14));

  float dist = 0.0;
  float glow = 0.0;
  float ribAccum = 0.0;
  float phaseAcc = 0.0;

  for (int i = 0; i < 20; i++) {
    vec3 pos = ro + rd * dist;
    float twist = pos.z * (0.18 + detail * 0.14) + t * 0.22;
    pos.xy = rot2(twist) * pos.xy;

    // Breathing hexagonal cathedral tunnel ribs
    float ang = safeAtan(pos.xy);
    float sides = 6.0;
    float poly = cos(floor(0.5 + ang / (TAU / sides)) * (TAU / sides) - ang);
    float rad = 1.12 + 0.12 * sin(pos.z * 0.65 + t) + sub * 0.14;
    float dTube = rad - length(pos.xy) * mix(1.0, poly, 0.60 + detail * 0.25);

    // Crisp luminous torus ribs separated by dark void along z
    float zRep = mod(pos.z + 0.72, 1.44) - 0.72;
    float dRib = length(vec2(abs(dTube), zRep)) - (0.042 + mid * 0.02);

    // Sharp angular struts along tunnel vertices
    float strut = abs(sin(ang * 3.0)) * 0.28 + abs(dTube);

    float d = min(abs(dTube) + 0.04, dRib);
    float stepD = max(0.06, d * 0.58);

    float fade = exp(-dist * 0.20);
    glow += exp(-strut * 14.0) * 0.14 * fade;
    ribAccum += exp(-abs(dRib) * 26.0) * 0.26 * fade;
    phaseAcc += fade * (0.045 + 0.025 * sin(pos.z * 0.55));

    dist += stepD;
    if (dist > 15.0) break;
  }

  float field = clamp(pow(1.0 - exp(-(glow * 0.75 + ribAccum * 0.95)), 1.35), 0.0, 1.0);
  float highlight = clamp(pow(1.0 - exp(-ribAccum * (0.85 + high * 0.65)), 1.4), 0.0, 1.0);
  float phase = phaseAcc + length(p) * 0.35 - t * 0.10;

  return vec3(field, highlight, phase);
}

// ------------------------------------------------------------
// 5: HYPERBOLIC BLOOM (Poincare disk / circle-inversion bloom)
// ------------------------------------------------------------
vec3 worldHyperbolic(vec2 p, float t, float detail, float sub, float mid, float high) {
  vec2 z = p * (0.95 - sub * 0.10);
  float rDisk = length(z);

  // Conformal Poincare-inspired inversion folding
  vec2 center = vec2(cos(t * 0.23), sin(t * 0.19)) * (0.42 + mid * 0.12);
  float invRad2 = 0.68 + detail * 0.24;

  float trap = 1e6;
  float foldSum = 0.0;
  z = rot2(t * 0.12) * z;

  for (int i = 0; i < 6; i++) {
    // Dihedral petal fold
    float a = safeAtan(z);
    float k = 5.0 + floor(detail * 3.0);
    float sec = TAU / k;
    a = abs(mod(a + sec * 0.5, sec) - sec * 0.5);
    z = vec2(cos(a), sin(a)) * length(z);

    // Hyperbolic circle inversion
    vec2 d = z - vec2(0.86, 0.24 + 0.08 * sin(t * 0.4));
    float d2 = dot(d, d);
    if (d2 < invRad2) {
      z = vec2(0.86, 0.24 + 0.08 * sin(t * 0.4)) + d * (invRad2 / max(0.04, d2));
      foldSum += 1.0;
    }
    z = rot2(0.28 + 0.08 * sin(t * 0.35)) * (z - center * 0.12);
    trap = min(trap, abs(length(z) - 0.52));
  }

  float filament = exp(-trap * (14.0 + detail * 10.0));
  float bloom = 0.5 + 0.5 * cos(foldSum * 1.15 - t * 0.9 + rDisk * 3.0);
  float horizon = smoothstep(1.55, 0.25, rDisk);

  float field = clamp((bloom * 0.55 + filament * 0.65) * (0.45 + 0.55 * horizon), 0.0, 1.0);
  float highlight = clamp(filament * (0.65 + high * 0.55), 0.0, 1.0);
  float phase = fract(foldSum * 0.16 + trap * 0.8 + t * 0.06);

  return vec3(field, highlight, phase);
}

// ------------------------------------------------------------
// 6: TURING CORAL (Living cellular Voronoi + reaction ridges)
// ------------------------------------------------------------
vec3 worldCoral(vec2 p, float t, float detail, float sub, float mid, float high) {
  vec2 q = p * (2.6 + detail * 2.2);
  // Subtle organic breathing warp
  q += vec2(sin(q.y * 0.9 + t * 0.6), cos(q.x * 0.9 - t * 0.5)) * (0.28 + mid * 0.18);

  vec2 n = floor(q);
  vec2 f = fract(q);

  float md1 = 8.0;
  float md2 = 8.0;
  float cellId = 0.0;

  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      vec2 g = vec2(float(i), float(j));
      vec2 o = hash22(n + g);
      o = 0.5 + 0.42 * sin(t * (0.75 + 0.35 * o.x) + TAU * o);
      vec2 r = g + o - f;
      float d = dot(r, r);
      if (d < md1) {
        md2 = md1;
        md1 = d;
        cellId = o.x;
      } else if (d < md2) {
        md2 = d;
      }
    }
  }

  float d1 = sqrt(md1);
  float border = sqrt(md2) - d1;
  float membrane = exp(-border * (11.0 + detail * 7.0));
  float turingWave = 0.5 + 0.5 * sin(d1 * (13.0 + detail * 8.0) - t * 2.0 - sub * 2.8);
  float nucleus = exp(-d1 * 4.5) * (0.45 + 0.55 * sin(t * 1.4 + cellId * TAU));

  float field = clamp(membrane * 0.72 + turingWave * 0.34 + nucleus * 0.32, 0.0, 1.0);
  float highlight = clamp(membrane * (0.55 + high * 0.6) + nucleus * (0.45 + sub * 0.4), 0.0, 1.0);
  float phase = fract(cellId * 0.6 + d1 * 0.55 + turingWave * 0.25 + t * 0.04);

  return vec3(field, highlight, phase);
}

// ------------------------------------------------------------
// 7: FILAMENT FLOW (Layered curl-noise starlight currents)
// ------------------------------------------------------------
vec3 worldFilament(vec2 p, float t, float detail, float sub, float mid, float high) {
  float accField = 0.0;
  float accGlow = 0.0;
  float accPhase = 0.0;

  for (int layer = 0; layer < 3; layer++) {
    float fl = float(layer);
    float scale = 1.4 + fl * 0.85 + detail * 0.7;
    vec2 uv = rot2(t * 0.07 * (fl + 1.0) + fl * 1.1) * (p * scale);

    // Curl-like stream displacement
    float n1 = fbm(uv + vec2(t * 0.22, -t * 0.16));
    float n2 = fbm(uv + vec2(-t * 0.18, t * 0.24) + vec2(3.1, 7.4));
    vec2 flow = uv + vec2(n1 - 0.5, n2 - 0.5) * (1.85 + mid * 0.8);

    float ribbon = sin(flow.y * (4.5 + detail * 3.5) + sin(flow.x * 2.6 + t) * 1.6);
    float strand = pow(clamp(1.0 - abs(ribbon), 0.0, 1.0), 6.0 - sub * 1.5);
    float softBody = smoothstep(0.15, 0.95, 1.0 - abs(ribbon)) * 0.36;

    float weight = 0.52 / (1.0 + fl * 0.45);
    accField += (softBody + strand * 0.85) * weight;
    accGlow += strand * weight * (0.75 + high * 0.65);
    accPhase += (n1 * 0.5 + fl * 0.22) * weight;
  }

  float field = clamp(accField, 0.0, 1.0);
  float highlight = clamp(accGlow, 0.0, 1.0);
  float phase = fract(accPhase + length(p) * 0.22 - t * 0.06);

  return vec3(field, highlight, phase);
}

vec3 evalWorld(int worldId, vec2 p, float t, float detail, float sub, float mid, float high) {
  if (worldId == 0) return worldVortex(p, t, detail, sub, mid, high);
  if (worldId == 1) return worldCymatics(p, t, detail, sub, mid, high);
  if (worldId == 2) return worldMandala(p, t, detail, sub, mid, high);
  if (worldId == 3) return worldNebula(p, t, detail, sub, mid, high);
  if (worldId == 4) return worldHyperspace(p, t, detail, sub, mid, high);
  if (worldId == 5) return worldHyperbolic(p, t, detail, sub, mid, high);
  if (worldId == 6) return worldCoral(p, t, detail, sub, mid, high);
  return worldFilament(p, t, detail, sub, mid, high);
}

vec3 shadeWorld(vec3 w, float phaseOffset, float intensity) {
  // Smooth cyclic phase (C-infinity continuous, zero fract() contour seams!)
  float cyc = 0.5 - 0.5 * cos((w.z + phaseOffset) * TAU);
  vec3 deep = uPalette[0] * 0.28;
  vec3 base = samplePalette(0.18 + 0.64 * cyc);
  vec3 jewel = samplePalette(0.42 + 0.48 * (0.5 - 0.5 * cos((w.z + phaseOffset + 0.24) * TAU)));
  vec3 peak = uPalette[4];

  // Crisp deep obsidian negative space + rich saturated chromatic mid-tones
  float body = smoothstep(0.18, 0.92, w.x);
  body = pow(body, 1.45);
  vec3 col = mix(deep, base, body);
  col += jewel * pow(w.y, 1.65) * (0.42 + intensity * 0.36);
  col += peak * pow(w.y, 3.2) * (0.20 + intensity * 0.22);
  return col;
}
` + WORLDS_NEW_GLSL + `

vec3 renderWorldColor(
  int worldId,
  vec2 p,
  float t,
  float detail,
  float sub,
  float mid,
  float high,
  float audioPhase,
  float extraPhaseOffset
) {
  if (worldId < 8) {
    vec3 w = evalWorld(worldId, p, t, detail, sub, mid, high);
    return shadeWorld(w, audioPhase + extraPhaseOffset, detail);
  }
  float ph = audioPhase + extraPhaseOffset;
  if (worldId == 8) return renderLaserLissajous(p, t, detail, sub, mid, high, ph);
  if (worldId == 9) return renderStarlightSwarm(p, t, detail, sub, mid, high, ph);
  if (worldId == 10) return renderFractalCathedral(p, t, detail, sub, mid, high, ph);
  if (worldId == 11) return renderIndrasPearls(p, t, detail, sub, mid, high, ph);
  if (worldId == 12) return renderQuasicrystal(p, t, detail, sub, mid, high, ph);
  if (worldId == 13) return renderQuantumOrbitals(p, t, detail, sub, mid, high, ph);
  if (worldId == 14) return renderChromaticOpWave(p, t, detail, sub, mid, high, ph);
  return renderLiquidOilMarble(p, t, detail, sub, mid, high, ph);
}

// Authentic p6m hexagonal Escher wallpaper tiling transform
vec2 hexTileTransform(vec2 p, float density) {
  vec2 q = p * density;
  const vec2 s = vec2(1.0, 1.7320508);
  vec2 h = s * 0.5;
  vec2 a = mod(q, s) - h;
  vec2 b = mod(q - h, s) - h;
  vec2 g = (dot(a, a) < dot(b, b)) ? a : b;
  // Mirror across 60-degree crystal axes inside each hexagon cell
  float ang = safeAtan(g);
  float sec = TAU / 6.0;
  ang = abs(mod(ang + sec * 0.5, sec) - sec * 0.5);
  return vec2(cos(ang), sin(ang)) * length(g) * 1.45;
}

void main() {
  float aspect = uResolution.x / max(1.0, uResolution.y);
  vec2 p = (vUv - 0.5) * 2.0;
  p.x *= aspect;

  float sub = uAudio.x;
  float mid = uAudio.y;
  float high = uAudio.z;
  float surge = uAudio.w;

  // Silky 2nd-order smoothed bass breathing (zero jittery rotational wobble!)
  float zoom = 1.0 - sub * (0.09 + uFeel.x * 0.06) - surge * 0.08;
  p *= zoom;

  // Gentle fluid beat halo on smooth musical swells
  float beatHalo = 0.0;
  if (surge > 0.02) {
    float rBeat = length(p);
    float ringPos = (1.0 - surge) * 1.15 + 0.16;
    float bd = (rBeat - ringPos) * 4.5;
    float pulseBand = exp(-(bd * bd)) * surge;
    beatHalo = pulseBand * 0.36;
  }

  // ------------------------------------------------------------
  // DIRECT INTERACTIVE CANVAS PLAY (Swirl + Gravity Vortex + Ripples)
  // ------------------------------------------------------------
  float interactionGlow = 0.0;

  if (uPointerEnergy > 0.002) {
    vec2 pPtr = (uPointerPos - 0.5) * 2.0;
    pPtr.x *= aspect;
    vec2 diff = p - pPtr;
    float d2 = dot(diff, diff);
    float inf = exp(-d2 * 4.2) * uPointerEnergy;
    p -= uPointerVel * inf * 0.19;
    float swirlAng = inf * 0.55 * (uPointerVel.x - uPointerVel.y);
    p = pPtr + rot2(swirlAng) * (p - pPtr);
    interactionGlow += inf * 0.26;
  }

  if (uVortexCharge > 0.002) {
    vec2 pVor = (uVortexPos - 0.5) * 2.0;
    pVor.x *= aspect;
    vec2 diff = p - pVor;
    float r = length(diff);
    float pull = exp(-r * 2.1) * uVortexCharge;
    p = pVor + rot2(pull * 1.65) * (diff * (1.0 - pull * 0.28));
    float ring = exp(-abs(r - (0.22 + 0.06 * sin(uTime * 6.0))) * 26.0) * uVortexCharge;
    interactionGlow += pull * 0.35 + ring * 0.85;
  }

  for (int i = 0; i < 4; i++) {
    vec4 rip = uRipples[i];
    if (rip.w > 0.005) {
      vec2 pRip = (rip.xy - 0.5) * 2.0;
      pRip.x *= aspect;
      vec2 diff = p - pRip;
      float r = length(diff);
      float waveRad = rip.z * 0.92;
      float env = exp(-rip.z * 1.15) * rip.w;
      float rd = (r - waveRad) * 11.5;
      float band = exp(-(rd * rd)) * env;
      float wave = sin((r - waveRad) * 32.0) * band;
      vec2 dir = (r > 1e-4) ? (diff / r) : vec2(0.0);
      p += dir * wave * 0.075;
      interactionGlow += band * 0.72;
    }
  }

  // ------------------------------------------------------------
  // 4-WAY OPTICAL LENS MULTIPLIER (Off / Kaleido / Hex Tile / Prism)
  // ------------------------------------------------------------
  float prismEdgeGlow = 0.0;
  if (uLensWeights.x > 0.002) {
    float rM = length(p);
    float aM = safeAtan(p);
    float sectors = 6.0 + floor(uFeel.x * 4.0) * 2.0;
    float sec = TAU / sectors;
    float foldedA = abs(mod(aM + sec * 0.5, sec) - sec * 0.5);
    vec2 pKaleido = vec2(cos(foldedA), sin(foldedA)) * rM;
    p = mix(p, pKaleido, smoothstep(0.0, 1.0, uLensWeights.x));
  }
  if (uLensWeights.y > 0.002) {
    vec2 pHex = hexTileTransform(p, 1.85 + uFeel.x * 1.25);
    p = mix(p, pHex, smoothstep(0.0, 1.0, uLensWeights.y));
  }
  if (uLensWeights.z > 0.002) {
    // Fractured optical crystal diamond prism facets
    vec2 q = rot2(0.42) * p * (2.2 + uFeel.x * 1.2);
    vec2 cell = floor(q);
    vec2 f = fract(q) - 0.5;
    vec2 offset = (hash22(cell) - 0.5) * 0.52;
    vec2 pPrism = rot2(-0.42) * (abs(f) * 1.85 + offset);
    float bevel = exp(-min(abs(0.5 - abs(f.x)), abs(0.5 - abs(f.y))) * 24.0);
    prismEdgeGlow = bevel * uLensWeights.z * 0.35;
    p = mix(p, pPrism, smoothstep(0.0, 1.0, uLensWeights.z));
  }

  // ------------------------------------------------------------
  // LIVE DUAL-WORLD OPTICAL FUSION (Across all 16 worlds!)
  // ------------------------------------------------------------
  float detail = clamp(uFeel.x + mid * 0.14, 0.0, 1.0);
  vec3 colA = renderWorldColor(uWorldA, p, uTime, detail, sub, mid, high, uAudioPhase, 0.0);

  vec3 finalCol = colA;
  if (uBlend > 0.004 && uWorldA != uWorldB) {
    float hybridBridge = sin(uBlend * PI);
    // Gentle low-frequency harmonic warp preserves crisp 3D stars & specular spheres during blends
    vec2 crossWarp = vec2(
      sin(p.y * 2.1 + uTime * 0.35),
      cos(p.x * 2.1 - uTime * 0.30)
    ) * (0.028 * hybridBridge);

    vec3 colB = renderWorldColor(uWorldB, p + crossWarp, uTime * 1.02 + 5.3, detail, sub, mid, high, uAudioPhase, 0.17);
    vec3 mixed = mix(colA, colB, smoothstep(0.0, 1.0, uBlend));
    vec3 opticalFuse = sqrt(max(colA, vec3(0.0)) * max(colB, vec3(0.0)));
    finalCol = mixed + opticalFuse * (0.20 * hybridBridge);
  }

  // Silky audio luminescence, beat swell, prism bevel gleam & touch light
  vec3 touchTint = mix(uPalette[2], uPalette[4], 0.55);
  finalCol += touchTint * (interactionGlow * 0.48 + beatHalo * 0.38 + prismEdgeGlow);
  finalCol *= 0.88 + sub * 0.34 + high * 0.16 + surge * 0.36;

  // Store with generous dynamic headroom so RGBA8 fallback never clips highlights flat
  fragColor = vec4(max(finalCol, vec3(0.0)) * 0.78, 1.0);
}
`;

export const COMPOSITE_FRAG_SHADER = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uCurrent;
uniform sampler2D uPrev;
uniform float uTrail;     // 0.08..0.28 crisp liquid persistence (keeps geometry razor-sharp!)
uniform float uPulse;     // subtle micro-zoom breath

void main() {
  vec2 centered = vUv - 0.5;
  vec3 curr = texture(uCurrent, vUv).rgb;
  vec2 prevUv = 0.5 + centered * (0.9975 - uPulse * 0.0025);
  vec3 prev = texture(uPrev, prevUv).rgb;

  // Crisp exponential persistence: silky trails with zero milky haze or blurry double-vision
  vec3 accum = mix(curr, prev * 0.82, clamp(uTrail, 0.0, 0.30));
  fragColor = vec4(accum, 1.0);
}
`;

export const PRESENT_FRAG_SHADER = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uTexture;
uniform float uPrism;

vec3 acesToneMap(vec3 x) {
  const float a = 2.51;
  const float b = 0.03;
  const float c = 2.43;
  const float d = 0.59;
  const float e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}

void main() {
  vec2 centered = vUv - 0.5;
  float r2 = dot(centered, centered);

  // Subtle radial chromatic prism dispersion on beats & touch bursts (applied once at display)
  vec2 chromaOff = centered * (0.0014 + uPrism * 0.009);
  vec3 col;
  col.r = texture(uTexture, vUv + chromaOff).r;
  col.g = texture(uTexture, vUv).g;
  col.b = texture(uTexture, vUv - chromaOff).b;

  // Restore HDR headroom & preserve velvety deep black space before single-pass ACES tone map
  col = max(col / 0.78 - vec3(0.025), vec3(0.0)) * 1.24;
  vec3 mapped = acesToneMap(col);

  // Jewel-like saturation polish
  float luma = dot(mapped, vec3(0.2126, 0.7152, 0.0722));
  mapped = clamp(mix(vec3(luma), mapped, 1.22), 0.0, 1.0);

  // Subtle vignette framing the floating Liquid Glass dock
  float vignette = smoothstep(1.20, 0.20, r2 * 1.38);
  mapped *= mix(0.62, 1.0, vignette);

  fragColor = vec4(mapped, 1.0);
}
`;
