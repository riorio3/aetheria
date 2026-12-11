// 8 brand-new radically distinct visual species (indices 8..15),
// each returning direct RGB color with its own material/lighting signature.
export const WORLDS_NEW_GLSL = `
// Exact closed-form 4th-power integral of w^3 / (||q - (a + s*dir)||^2 + w^2)^2 along [a, b].
// Vertex-seamless across shared polyline endpoints while decaying ~700x faster in empty space!
float laserAntideriv(float s, float h) {
  return (s / (s * s + h * h) + atan(s / h) / h) / (2.0 * h * h);
}

float laserSegmentIntegral(vec2 q, vec2 a, vec2 b, float w) {
  vec2 ab = b - a;
  float len = length(ab);
  if (len < 1e-5) return 0.0;
  vec2 dir = ab / len;
  vec2 pa = q - a;
  float proj = dot(pa, dir);
  float perp = pa.x * dir.y - pa.y * dir.x;
  float h = sqrt(perp * perp + w * w);
  return (laserAntideriv(len - proj, h) - laserAntideriv(-proj, h)) * (w * w * w);
}

// ------------------------------------------------------------
// 8: LASER LISSAJOUS (Analytic seamless neon harmonic laser ribbons)
// ------------------------------------------------------------
vec3 renderLaserLissajous(vec2 p, float t, float detail, float sub, float mid, float high, float audioPhase) {
  vec2 q = p * (1.14 - sub * 0.08);
  float freqX = 2.0 + floor(detail * 3.0);
  float freqY = freqX + 1.0 + floor(0.5 + 0.5 * sin(t * 0.19));

  // Crisp subtle oscilloscope grid on deep obsidian black
  vec2 grid = abs(fract(q * 3.0 - 0.5) - 0.5);
  float gridLine = exp(-min(grid.x, grid.y) * 58.0) * 0.048;
  vec3 col = uPalette[0] * 0.12 + uPalette[1] * gridLine;

  const int STEPS = 144;
  vec2 prev1 = vec2(0.0);
  vec2 prev2 = vec2(0.0);
  float prevS = 0.0;

  vec3 beam1Acc = vec3(0.0);
  vec3 beam2Acc = vec3(0.0);
  float wCore = 0.008 + sub * 0.0025;
  float wHalo = 0.036 + mid * 0.012;

  for (int i = 0; i <= STEPS; i++) {
    float s = float(i) / float(STEPS) * TAU;
    float wobble = 0.12 * sin(s * 3.0 + t * 0.85) * (0.4 + mid * 0.8);
    vec2 pt1 = vec2(
      sin(freqX * s + t * 0.72 + wobble),
      sin(freqY * s - t * 0.48)
    ) * (0.78 + 0.09 * sub);
    vec2 pt2 = vec2(
      cos((freqX + 1.0) * s - t * 0.55),
      sin((freqY + 1.0) * s + t * 0.62 - wobble)
    ) * (0.64 + 0.08 * mid);

    if (i > 0) {
      float sMid = 0.5 * (prevS + s);
      float core1 = laserSegmentIntegral(q, prev1, pt1, wCore) * 0.82;
      float halo1 = laserSegmentIntegral(q, prev1, pt1, wHalo) * 0.34;
      vec3 c1 = samplePalette(0.24 + 0.68 * (0.5 - 0.5 * cos(sMid + audioPhase * TAU)));
      beam1Acc += mix(c1, uPalette[4], 0.55) * core1 + c1 * halo1;

      float core2 = laserSegmentIntegral(q, prev2, pt2, wCore * 1.05) * 0.64;
      float halo2 = laserSegmentIntegral(q, prev2, pt2, wHalo * 1.05) * 0.25;
      vec3 c2 = samplePalette(0.36 + 0.58 * (0.5 - 0.5 * cos(sMid * 1.5 - audioPhase * TAU + 1.8)));
      beam2Acc += mix(c2, uPalette[4], 0.42) * core2 + c2 * halo2;
    }
    prev1 = pt1;
    prev2 = pt2;
    prevS = s;
  }

  vec3 ribbons = beam1Acc * (1.05 + high * 0.45 + sub * 0.28) + beam2Acc * (0.90 + mid * 0.35);
  col += ribbons / (1.0 + ribbons * 0.36);
  return col;
}

// ------------------------------------------------------------
// 9: STARLIGHT SWARM (Multi-layer 3D flying particle galaxy)
// ------------------------------------------------------------
vec3 renderStarlightSwarm(vec2 p, float t, float detail, float sub, float mid, float high, float audioPhase) {
  vec3 col = uPalette[0] * 0.16;
  // Soft cosmic dust nebula backdrop
  float dust = fbm(p * 1.4 + vec2(t * 0.08, -t * 0.06));
  col += samplePalette(0.18 + 0.48 * dust) * smoothstep(0.36, 0.94, dust) * 0.20;

  float fly = t * (0.34 + detail * 0.28);
  for (int layer = 0; layer < 5; layer++) {
    float fl = float(layer);
    float depth = fract(fl * 0.20 - fly);
    float scale = mix(11.0, 1.35, depth);
    float fade = smoothstep(0.0, 0.22, depth) * smoothstep(1.0, 0.72, depth);

    vec2 uv = rot2(fl * 0.55 + t * 0.04) * p * scale + vec2(fl * 13.7, fl * 7.3);
    vec2 cell = floor(uv);
    vec2 local = fract(uv) - 0.5;

    for (int oy = -1; oy <= 1; oy++) {
      for (int ox = -1; ox <= 1; ox++) {
        vec2 neighbor = vec2(float(ox), float(oy));
        vec2 rnd = hash22(cell + neighbor);
        vec2 starPos = neighbor + (rnd - 0.5) * 0.78 - local;
        vec2 radialDir = (length(p) > 1e-4) ? normalize(p) : vec2(1.0, 0.0);
        float streakAlong = dot(starPos, radialDir);
        vec2 stretched = starPos - radialDir * streakAlong * (0.12 + sub * 0.24);
        float d = length(stretched);

        float twinkle = 0.62 + 0.38 * sin(t * (2.6 + rnd.x * 5.0) + rnd.y * TAU);
        float size = 0.015 + 0.024 * rnd.y * (1.0 + high * 0.45);
        float spark = (size / (d * d + 0.00055)) * 0.032 + exp(-d * 34.0) * 0.65;
        spark *= fade * twinkle;

        float cPhase = 0.22 + 0.72 * (0.5 - 0.5 * cos((rnd.x + fl * 0.17 + audioPhase) * TAU));
        vec3 starCol = mix(samplePalette(cPhase), uPalette[4], 0.52);
        col += starCol * spark * (0.85 + mid * 0.42);
      }
    }
  }
  return col;
}

// ------------------------------------------------------------
// 10: FRACTAL CATHEDRAL (3D raymarched lit folded crystal architecture)
// ------------------------------------------------------------
float cathedralMap(vec3 pos, float t, float detail, out float trapOut) {
  vec3 q = pos;
  q.z = mod(q.z + 2.2, 4.4) - 2.2;
  q.xy = rot2(pos.z * 0.12 + t * 0.08) * q.xy;
  q.xy = mod(q.xy + 1.9, 3.8) - 1.9;

  float scale = 1.0;
  float trap = 1e5;
  float foldAngle = 0.38 + detail * 0.24 + 0.08 * sin(t * 0.25);

  for (int i = 0; i < 4; i++) {
    q = abs(q) - vec3(0.62, 0.54, 0.68);
    q.xz = rot2(foldAngle) * q.xz;
    q.xy = rot2(0.32) * q.xy;
    float k = 1.52;
    q *= k;
    scale *= k;
    trap = min(trap, length(q.xy));
  }

  trapOut = trap;
  float box = length(max(abs(q) - vec3(0.45, 0.45, 0.45), 0.0)) - 0.08;
  float cutout = 0.52 - length(pos.xy);
  return max(box / scale, cutout * 0.35);
}

vec3 renderFractalCathedral(vec2 p, float t, float detail, float sub, float mid, float high, float audioPhase) {
  vec3 ro = vec3(0.18 * sin(t * 0.25), 0.15 * cos(t * 0.21), t * (0.95 + detail * 0.45));
  vec3 rd = normalize(vec3(p, 1.25));
  rd.xy = rot2(0.08 * sin(t * 0.18)) * rd.xy;

  float dist = 0.0;
  float trap = 0.0;
  bool hit = false;
  float glow = 0.0;

  for (int i = 0; i < 34; i++) {
    vec3 pos = ro + rd * dist;
    float d = cathedralMap(pos, t, detail, trap);
    glow += exp(-abs(d) * 24.0) * 0.032 * exp(-dist * 0.16);
    if (d < 0.004) {
      hit = true;
      break;
    }
    dist += d * 0.72;
    if (dist > 14.0) break;
  }

  vec3 fogCol = uPalette[0] * 0.35 + uPalette[1] * 0.12;
  if (!hit) {
    return fogCol + samplePalette(0.55) * glow * (0.8 + sub * 0.6);
  }

  vec3 pos = ro + rd * dist;
  float eps = 0.006;
  float tmp;
  vec3 n = normalize(vec3(
    cathedralMap(pos + vec3(eps, 0.0, 0.0), t, detail, tmp) - cathedralMap(pos - vec3(eps, 0.0, 0.0), t, detail, tmp),
    cathedralMap(pos + vec3(0.0, eps, 0.0), t, detail, tmp) - cathedralMap(pos - vec3(0.0, eps, 0.0), t, detail, tmp),
    cathedralMap(pos + vec3(0.0, 0.0, eps), t, detail, tmp) - cathedralMap(pos - vec3(0.0, 0.0, eps), t, detail, tmp)
  ));

  vec3 lightDir = normalize(vec3(0.55, 0.75, -0.45));
  float diff = max(0.0, dot(n, lightDir));
  float rim = pow(clamp(1.0 - max(0.0, dot(n, -rd)), 0.0, 1.0), 3.0);
  float spec = pow(max(0.0, dot(reflect(-lightDir, n), -rd)), 18.0);

  float matIdx = 0.20 + 0.70 * (0.5 - 0.5 * cos((trap * 0.45 + pos.z * 0.15 + audioPhase) * TAU));
  vec3 albedo = samplePalette(matIdx);
  vec3 rimTint = samplePalette(0.65 + 0.30 * (0.5 - 0.5 * cos(audioPhase * TAU + 1.2)));

  vec3 lit = albedo * (0.22 + 0.92 * diff) + rimTint * rim * (0.85 + mid * 0.65) + uPalette[4] * spec * (0.75 + high * 0.7);
  lit += rimTint * glow * (0.9 + sub * 0.6);

  float fog = exp(-dist * 0.17);
  return mix(fogCol, lit, fog);
}

// ------------------------------------------------------------
// 11: INDRA'S PEARLS (3D raymarched reflective nested crystal pearl lattice)
// ------------------------------------------------------------
float pearlsMap(vec3 pos, float t, float detail, float sub, out float idOut) {
  vec3 p = pos;
  p.xy = rot2(pos.z * 0.07 + t * 0.12) * p.xy;

  // Offset XY by half a cell so pearl columns sit at (+/-spacing/2, +/-spacing/2),
  // leaving a wide-open central flight corridor along Z with zero camera collisions!
  float spacing = 2.25 - detail * 0.25;
  p.xy += vec2(spacing * 0.5);
  vec3 cellId = floor((p + spacing * 0.5) / spacing);
  vec3 q = mod(p + spacing * 0.5, spacing) - spacing * 0.5;

  // Primary glossy crystal pearl (bounded radius <= 0.41)
  float mainRad = 0.36 + 0.03 * sin(t * 1.1 + cellId.x + cellId.z) + sub * 0.03;
  float dMain = length(q) - mainRad;

  // 6 tangent orbiting satellite pearls around cardinal axes (outer cluster <= 0.62)
  vec3 qs = q;
  qs.xz = rot2(t * 0.45 + cellId.y * 0.7) * qs.xz;
  qs.xy = rot2(t * 0.32) * qs.xy;
  vec3 qa = abs(qs);
  float satRad = 0.125 + sub * 0.015;
  vec3 satCenter =
    (qa.x >= qa.y && qa.x >= qa.z)
      ? vec3(mainRad + satRad, 0.0, 0.0)
      : (qa.y >= qa.z)
        ? vec3(0.0, mainRad + satRad, 0.0)
        : vec3(0.0, 0.0, mainRad + satRad);
  float dSat = length(qa - satCenter) - satRad;

  idOut = hash21(cellId.xy + cellId.z * 1.7) + (dSat < dMain ? 0.35 : 0.0);
  return min(dMain, dSat);
}

vec3 renderIndrasPearls(vec2 p, float t, float detail, float sub, float mid, float high, float audioPhase) {
  vec3 ro = vec3(0.14 * sin(t * 0.22), 0.12 * cos(t * 0.18), t * (0.75 + detail * 0.28));
  vec3 rd = normalize(vec3(p, 1.32));

  float dist = 0.0;
  float pearlId = 0.0;
  bool hit = false;
  float halo = 0.0;

  for (int i = 0; i < 48; i++) {
    vec3 pos = ro + rd * dist;
    float d = pearlsMap(pos, t, detail, sub, pearlId);
    halo += exp(-abs(d) * 20.0) * 0.020 * exp(-dist * 0.14);
    if (d < 0.0025) {
      hit = true;
      break;
    }
    dist += d * 0.88;
    if (dist > 20.0) break;
  }

  vec3 spaceBg = uPalette[0] * 0.14;
  if (!hit) {
    return spaceBg + samplePalette(0.45 + 0.35 * (0.5 - 0.5 * cos(audioPhase * TAU))) * halo;
  }

  vec3 pos = ro + rd * dist;
  float eps = 0.004;
  float tmp;
  vec3 n = normalize(vec3(
    pearlsMap(pos + vec3(eps, 0.0, 0.0), t, detail, sub, tmp) - pearlsMap(pos - vec3(eps, 0.0, 0.0), t, detail, sub, tmp),
    pearlsMap(pos + vec3(0.0, eps, 0.0), t, detail, sub, tmp) - pearlsMap(pos - vec3(0.0, eps, 0.0), t, detail, sub, tmp),
    pearlsMap(pos + vec3(0.0, 0.0, eps), t, detail, sub, tmp) - pearlsMap(pos - vec3(0.0, 0.0, eps), t, detail, sub, tmp)
  ));

  vec3 l1 = normalize(vec3(0.62, 0.72, -0.52));
  vec3 l2 = normalize(vec3(-0.7, -0.35, -0.45));
  vec3 refl = reflect(rd, n);

  float diff = max(0.0, dot(n, l1));
  float bounce = max(0.0, dot(n, l2)) * 0.38;
  float spec1 = pow(max(0.0, dot(refl, l1)), 48.0);
  float spec2 = pow(max(0.0, dot(refl, l2)), 22.0) * 0.45;
  float fresnel = pow(clamp(1.0 - max(0.0, dot(n, -rd)), 0.0, 1.0), 2.8);

  // Iridescent reflective studio bands on each crystal pearl
  float envBand = 0.5 + 0.5 * sin(refl.y * 5.0 + refl.x * 3.0 + t * 0.5);
  float iridPhase = 0.18 + 0.76 * (0.5 - 0.5 * cos((pearlId + fresnel * 0.85 + audioPhase) * TAU));
  vec3 basePearl = samplePalette(iridPhase);
  vec3 chromeRim = mix(samplePalette(0.72 + 0.25 * envBand), uPalette[4], 0.55);

  vec3 col = basePearl * (0.16 + 0.78 * diff + bounce);
  col += chromeRim * fresnel * (1.08 + mid * 0.55);
  col += chromeRim * pow(envBand, 3.0) * 0.26;
  col += vec3(1.0) * (spec1 * (1.25 + high * 0.55) + spec2);

  float fog = exp(-dist * 0.11);
  return mix(spaceBg, col, fog) + chromeRim * halo * 0.30;
}

// ------------------------------------------------------------
// 12: QUASICRYSTAL MOSAIC (Crisp 5/7-fold stained-glass Penrose facets)
// ------------------------------------------------------------
vec3 renderQuasicrystal(vec2 p, float t, float detail, float sub, float mid, float high, float audioPhase) {
  float kScale = 9.5 + detail * 8.5 - sub * 1.2;
  vec2 q = rot2(t * 0.06) * p * kScale;

  int waves = (detail > 0.52) ? 7 : 5;
  float sumW = 0.0;
  float sumC = 0.0;
  float edgeMin = 1.0;

  for (int i = 0; i < 7; i++) {
    if (i >= waves) break;
    float ang = float(i) * PI / float(waves);
    vec2 dir = vec2(cos(ang), sin(ang));
    float proj = dot(q, dir) + t * (0.55 + 0.12 * float(i % 2));
    float s = sin(proj);
    float c = cos(proj);
    sumW += s;
    sumC += c;
    // Crisp stained-glass facet lead-lines where individual plane waves cross zero
    edgeMin = min(edgeMin, abs(s));
  }

  float normW = sumW / float(waves);
  float normC = sumC / float(waves);
  // Quantized tile facet elevation for unmistakable crystalline mosaic planes
  float facet = floor((normW * 0.5 + 0.5) * 6.0) / 6.0;
  float smoothFacet = mix(normW * 0.5 + 0.5, facet, 0.58);

  float leadLine = smoothstep(0.035, 0.11, edgeMin);
  float bevelGlow = exp(-edgeMin * 26.0) * (0.48 + high * 0.55);

  float tilePhase = 0.16 + 0.76 * (0.5 - 0.5 * cos((smoothFacet * 1.45 + normC * 0.45 + audioPhase) * TAU));
  vec3 glassCol = samplePalette(tilePhase);
  vec3 sheen = samplePalette(0.68 + 0.28 * (0.5 - 0.5 * cos((normC + audioPhase) * TAU)));

  vec3 col = glassCol * (0.28 + 0.78 * smoothFacet) * mix(0.22, 1.0, leadLine);
  col += sheen * bevelGlow * (0.65 + mid * 0.45);
  col += uPalette[4] * pow(bevelGlow, 2.2) * 0.35;
  return col;
}

// ------------------------------------------------------------
// 13: QUANTUM ORBITALS (3D spherical-harmonic glowing probability shells)
// ------------------------------------------------------------
vec3 renderQuantumOrbitals(vec2 p, float t, float detail, float sub, float mid, float high, float audioPhase) {
  vec2 q = rot2(t * 0.11) * (p * (1.35 - sub * 0.12));
  float r = length(q);
  float theta = safeAtan(q);

  float mOrder = 2.0 + floor(detail * 4.0);
  float radialFreq = 4.2 + detail * 4.5;

  // Multi-shell radial standing wave * spherical harmonic angular lobes
  float psi1 = sin(r * radialFreq - t * 1.1) * cos(mOrder * theta + t * 0.35) * exp(-r * 0.65);
  float psi2 = cos(r * (radialFreq * 1.45) + t * 0.85) * sin((mOrder + 1.0) * theta - t * 0.28) * exp(-r * 0.55);
  float prob = psi1 * psi1 + psi2 * psi2 * (0.65 + mid * 0.55);

  // Crisp glowing nodal interference shells & orbital electron rings
  float nodal = exp(-abs(psi1 + psi2 * 0.6) * 18.0) * exp(-r * 0.52);
  float orbitRing = exp(-abs(r - (0.55 + 0.14 * sin(t * 0.65 + sub * 1.4))) * 28.0);
  float nucleus = exp(-r * 7.5) * (0.75 + sub * 0.55);

  float cPhase = 0.22 + 0.70 * (0.5 - 0.5 * cos((psi1 * 0.85 + r * 0.45 + audioPhase) * TAU));
  vec3 cloudCol = samplePalette(cPhase);
  vec3 nodeCol = samplePalette(0.65 + 0.30 * (0.5 - 0.5 * cos((psi2 + audioPhase + 0.3) * TAU)));

  vec3 col = uPalette[0] * 0.24;
  col += cloudCol * smoothstep(0.05, 0.85, prob * 1.55) * 0.95;
  col += nodeCol * nodal * (0.68 + high * 0.55);
  col += mix(nodeCol, uPalette[4], 0.55) * (orbitRing * 0.62 + nucleus);
  return col;
}

// ------------------------------------------------------------
// 14: CHROMATIC OP-WAVE (Full-frame wall-to-wall vibrant op-art bands)
// ------------------------------------------------------------
vec3 renderChromaticOpWave(vec2 p, float t, float detail, float sub, float mid, float high, float audioPhase) {
  vec2 q = p * (1.65 + detail * 1.15 - sub * 0.14);
  q = rot2(t * 0.08) * q;

  // Breathing moire dual-center wave interference covering 100% of frame
  vec2 c1 = vec2(0.55 * sin(t * 0.34), 0.42 * cos(t * 0.29));
  vec2 c2 = -c1;

  float d1 = length(q - c1);
  float d2 = length(q - c2);
  float a1 = safeAtan(q - c1);
  float a2 = safeAtan(q - c2);

  float w1 = sin(d1 * (7.5 + detail * 5.0) - t * 1.65 + a1 * 2.0);
  float w2 = cos(d2 * (7.5 + detail * 5.0) - t * 1.45 - a2 * 2.0);
  float wave = 0.5 * (w1 + w2);

  // Full-frame crisp saturated color bands (bold chromatic energy, never dark void!)
  float bandPhase = 0.14 + 0.82 * (0.5 - 0.5 * cos((wave * 0.72 + (d1 - d2) * 0.22 + audioPhase) * TAU));
  vec3 vivid = samplePalette(bandPhase);
  float contour = pow(max(0.0, 1.0 - abs(wave)), 3.2);
  vec3 crest = samplePalette(0.55 + 0.42 * (0.5 - 0.5 * cos((wave + audioPhase + 0.35) * TAU)));

  vec3 col = mix(vivid * 0.58, vivid * 1.06, smoothstep(-0.7, 0.7, wave));
  col += crest * contour * (0.38 + high * 0.45 + mid * 0.25);
  return col;
}

// ------------------------------------------------------------
// 15: LIQUID OIL MARBLE (Full-frame psychedelic 60s liquid light show)
// ------------------------------------------------------------
vec3 renderLiquidOilMarble(vec2 p, float t, float detail, float sub, float mid, float high, float audioPhase) {
  vec2 uv = p * (1.25 + detail * 0.55);
  float drift = t * 0.28;

  // Iterative incompressible-style fluid marbling folds
  for (int i = 1; i <= 5; i++) {
    float fi = float(i);
    uv.x += (0.42 / fi) * sin(fi * 2.1 * uv.y + drift + 0.6 * fi + mid * 0.45);
    uv.y += (0.42 / fi) * cos(fi * 2.1 * uv.x - drift * 0.85 + 1.1 * fi - sub * 0.35);
  }

  float swirl = sin(uv.x * 1.7 + uv.y * 1.5);
  float vein = exp(-abs(swirl) * 8.5);
  float pigment = 0.5 - 0.5 * cos((uv.x * 0.38 - uv.y * 0.32 + audioPhase) * TAU);

  // Glossy oil-surface specular sheen computed from fluid gradient proxy
  float gloss = pow(max(0.0, 0.5 + 0.5 * cos(uv.x * 2.6 - uv.y * 2.2 + t * 0.5)), 5.0);

  vec3 baseOil = samplePalette(0.16 + 0.76 * pigment);
  vec3 ribbonCol = samplePalette(0.35 + 0.60 * (0.5 - 0.5 * cos((pigment + 0.36 + audioPhase) * TAU)));

  vec3 col = mix(baseOil * 0.72, baseOil * 1.05, 0.5 + 0.5 * swirl);
  col = mix(col, ribbonCol, vein * 0.72);
  col += uPalette[4] * gloss * (0.34 + high * 0.42);
  return col;
}
`;
