// 8 brand-new radically distinct visual species (indices 8..15),
// each returning direct RGB color with its own material/lighting signature.
export const WORLDS_NEW_GLSL = `
// Exact closed-form 5/2-power integral of w^4 / (||q - (a + s*dir)||^2 + w^2)^(5/2) along [a, b].
// Antiderivative: F(u) = u*(3 - u^2) / (3*h^4) where u = s / sqrt(s^2 + h^2).
// 100% vertex-seamless across shared endpoints, 1/r^4 dark-space falloff, ZERO atan() or sqrt()!
vec2 laserSegmentCoreHalo(vec2 q, vec2 a, vec2 b, float wCore2, float wHalo2, float cullDist2) {
  vec2 ab = b - a;
  float lenSq = dot(ab, ab);
  if (lenSq < 1e-10) return vec2(0.0);
  vec2 pa = q - a;
  float projRaw = dot(pa, ab);
  float tClamped = clamp(projRaw / lenSq, 0.0, 1.0);
  vec2 diff = pa - ab * tClamped;
  float d2 = dot(diff, diff);
  if (d2 >= cullDist2) return vec2(0.0);

  float invLen = inversesqrt(lenSq);
  float len = lenSq * invLen;
  float proj = projRaw * invLen;
  float perp = (pa.x * ab.y - pa.y * ab.x) * invLen;
  float perp2 = perp * perp;
  float s1 = len - proj;
  float s0 = -proj;
  vec2 pb = q - b;
  float da2 = dot(pa, pa);
  float db2 = dot(pb, pb);

  // Smooth C1 feather to zero before cull boundary guarantees zero AABB edge seams
  float fade = smoothstep(cullDist2, cullDist2 * 0.38, d2);
  float hHalo2 = perp2 + wHalo2;
  float u1H = s1 * inversesqrt(db2 + wHalo2);
  float u0H = s0 * inversesqrt(da2 + wHalo2);
  float polyH = (u1H * (3.0 - u1H * u1H) - u0H * (3.0 - u0H * u0H)) * 0.3927;
  float halo = polyH * ((wHalo2 * wHalo2) / (hHalo2 * hHalo2)) * fade;

  // Core falls off as 1/r^4; only evaluate when close to ribbon
  float core = 0.0;
  if (d2 < 0.0042) {
    float hCore2 = perp2 + wCore2;
    float u1C = s1 * inversesqrt(db2 + wCore2);
    float u0C = s0 * inversesqrt(da2 + wCore2);
    float polyC = (u1C * (3.0 - u1C * u1C) - u0C * (3.0 - u0C * u0C)) * 0.3927;
    core = polyC * ((wCore2 * wCore2) / (hCore2 * hCore2));
  }
  return vec2(core, halo);
}

// ------------------------------------------------------------
// 8: LASER LISSAJOUS (Analytic seamless neon harmonic laser ribbons)
// ------------------------------------------------------------
vec3 renderLaserLissajous(vec2 p, float t, float detail, float sub, float mid, float high, float audioPhase) {
  vec2 q = p * (1.14 - sub * 0.08);

  // Crisp subtle oscilloscope grid on deep obsidian black (clears post-process black floor cleanly)
  vec2 grid = abs(fract(q * 3.0 - 0.5) - 0.5);
  float gridLine = exp(-min(grid.x, grid.y) * 50.0) * 0.11;
  vec3 col = uPalette[0] * 0.16 + mix(uPalette[1], uPalette[2], 0.45) * gridLine;

  // Fast outer bounding-box reject skips ~48% of widescreen pixels immediately
  if (abs(q.x) > 1.10 || abs(q.y) > 1.10) {
    return col;
  }

  vec3 beam1Acc = vec3(0.0);
  vec3 beam2Acc = vec3(0.0);
  float wCore = 0.009 + sub * 0.0028;
  float wHalo = 0.040 + mid * 0.012;
  float wCore1Sq = wCore * wCore;
  float wHalo1Sq = wHalo * wHalo;
  float wCore2Sq = wCore1Sq * 1.1025;
  float wHalo2Sq = wHalo1Sq * 1.1025;
  const float CULL_D2 = 0.0256; // radius 0.16 (tight 1/r^4 falloff -> <0.001 at boundary)
  const float COARSE_D2 = 0.044; // coarse chord gate before Catmull-Rom midpoint subdivision
  const float INV_STEPS = 1.0 / 80.0;
  float audioTau = audioPhase * TAU;

  // 16 tight 5-segment chunk AABBs + on-demand Catmull-Rom midpoint subdivision (160 smooth curved segments!)
  for (int c = 0; c < 16; c++) {
    vec4 bb = uLissBounds1[c];
    if (q.x < bb.x || q.x > bb.z || q.y < bb.y || q.y > bb.w) continue;

    int base = c * 5;
    vec2 p1 = uLissPts[base].xy;
    for (int j = 0; j < 5; j++) {
      int i1 = base + j;
      int i2 = (i1 + 1 == 80) ? 0 : (i1 + 1);
      vec2 p2 = uLissPts[i2].xy;

      // Cheap coarse chord reject skips ~80% of segments before touching neighbors/integrals
      vec2 chord = p2 - p1;
      float cLenSq = dot(chord, chord);
      if (cLenSq > 1e-10) {
        vec2 pa = q - p1;
        float tc = clamp(dot(pa, chord) / cLenSq, 0.0, 1.0);
        vec2 cd = pa - chord * tc;
        if (dot(cd, cd) < COARSE_D2) {
          int i0 = (i1 == 0) ? 79 : (i1 - 1);
          int i3 = (i2 + 1 == 80) ? 0 : (i2 + 1);
          vec2 midPt = 0.5625 * (p1 + p2) - 0.0625 * (uLissPts[i0].xy + uLissPts[i3].xy);
          vec2 ch = laserSegmentCoreHalo(q, p1, midPt, wCore1Sq, wHalo1Sq, CULL_D2)
                  + laserSegmentCoreHalo(q, midPt, p2, wCore1Sq, wHalo1Sq, CULL_D2);
          if (ch.x + ch.y > 1e-5) {
            float sMid = (float(i1) + 0.5) * INV_STEPS * TAU;
            vec3 c1 = samplePalette(0.24 + 0.68 * (0.5 - 0.5 * cos(sMid + audioTau)));
            beam1Acc += mix(c1, uPalette[4], 0.55) * (ch.x * 0.86) + c1 * (ch.y * 0.42);
          }
        }
      }
      p1 = p2;
    }
  }

  // 16 tight 5-segment chunk AABBs + on-demand Catmull-Rom midpoint subdivision for Beam 2
  for (int c = 0; c < 16; c++) {
    vec4 bb = uLissBounds2[c];
    if (q.x < bb.x || q.x > bb.z || q.y < bb.y || q.y > bb.w) continue;

    int base = c * 5;
    vec2 p1 = uLissPts[base].zw;
    for (int j = 0; j < 5; j++) {
      int i1 = base + j;
      int i2 = (i1 + 1 == 80) ? 0 : (i1 + 1);
      vec2 p2 = uLissPts[i2].zw;

      vec2 chord = p2 - p1;
      float cLenSq = dot(chord, chord);
      if (cLenSq > 1e-10) {
        vec2 pa = q - p1;
        float tc = clamp(dot(pa, chord) / cLenSq, 0.0, 1.0);
        vec2 cd = pa - chord * tc;
        if (dot(cd, cd) < COARSE_D2) {
          int i0 = (i1 == 0) ? 79 : (i1 - 1);
          int i3 = (i2 + 1 == 80) ? 0 : (i2 + 1);
          vec2 midPt = 0.5625 * (p1 + p2) - 0.0625 * (uLissPts[i0].zw + uLissPts[i3].zw);
          vec2 ch = laserSegmentCoreHalo(q, p1, midPt, wCore2Sq, wHalo2Sq, CULL_D2)
                  + laserSegmentCoreHalo(q, midPt, p2, wCore2Sq, wHalo2Sq, CULL_D2);
          if (ch.x + ch.y > 1e-5) {
            float sMid = (float(i1) + 0.5) * INV_STEPS * TAU;
            vec3 c2 = samplePalette(0.36 + 0.58 * (0.5 - 0.5 * cos(sMid * 1.5 - audioTau + 1.8)));
            beam2Acc += mix(c2, uPalette[4], 0.42) * (ch.x * 0.68) + c2 * (ch.y * 0.30);
          }
        }
      }
      p1 = p2;
    }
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
  // Soft 2-octave cosmic dust nebula backdrop
  vec2 dustP = p * 1.4 + vec2(t * 0.08, -t * 0.06);
  float dust = noise2(dustP) * 0.65 + noise2(dustP * 2.15 + vec2(1.7, 9.2)) * 0.35;
  col += samplePalette(0.18 + 0.48 * dust) * smoothstep(0.34, 0.94, dust) * 0.20;

  // Hoist loop-invariant vectors & audio multipliers outside the star loop!
  float pLenSq = dot(p, p);
  vec2 radialDir = (pLenSq > 1e-8) ? (p * inversesqrt(pLenSq)) : vec2(1.0, 0.0);
  float stretchAmt = 0.12 + sub * 0.22;
  float highBoost = 1.0 + high * 0.45;
  float midBoost = 0.85 + mid * 0.42;
  float audioTau = audioPhase * TAU;
  float fly = t * (0.34 + detail * 0.28);

  for (int layer = 0; layer < 5; layer++) {
    float fl = float(layer);
    float depth = fract(fl * 0.20 - fly);
    float scale = mix(11.0, 1.35, depth);
    float fade = smoothstep(0.0, 0.22, depth) * smoothstep(1.0, 0.72, depth);
    if (fade < 0.005) continue;

    vec2 uv = rot2(fl * 0.55 + t * 0.04) * p * scale + vec2(fl * 13.7, fl * 7.3);
    vec2 cell = floor(uv);
    vec2 local = fract(uv) - 0.5;
    float layerPhase = fl * 0.17 * TAU + audioTau;

    // Nearest 2x2 quadrant neighborhood (4 cells instead of 9 -> 2.25x faster with zero visible clipping!)
    vec2 stepDir = vec2(local.x >= 0.0 ? 1.0 : -1.0, local.y >= 0.0 ? 1.0 : -1.0);
    for (int iy = 0; iy < 2; iy++) {
      for (int ix = 0; ix < 2; ix++) {
        vec2 neighbor = vec2(ix == 0 ? 0.0 : stepDir.x, iy == 0 ? 0.0 : stepDir.y);
        vec2 rnd = hash22(cell + neighbor);
        vec2 starPos = neighbor + (rnd - 0.5) * 0.72 - local;
        float streakAlong = dot(starPos, radialDir);
        vec2 stretched = starPos - radialDir * (streakAlong * stretchAmt);
        float d2 = dot(stretched, stretched);
        if (d2 > 0.25) continue;

        float d = sqrt(d2);
        float cellFade = smoothstep(0.25, 0.12, d2);
        float twinkle = 0.62 + 0.38 * sin(t * (2.6 + rnd.x * 5.0) + rnd.y * TAU);
        float size = 0.015 + 0.024 * rnd.y * highBoost;
        float spark = (size / (d2 + 0.00055)) * 0.032 + exp(-d * 34.0) * 0.65;
        spark *= fade * twinkle * cellFade;

        float cPhase = 0.22 + 0.72 * (0.5 - 0.5 * cos(rnd.x * TAU + layerPhase));
        vec3 starCol = mix(samplePalette(cPhase), uPalette[4], 0.52);
        col += starCol * (spark * midBoost);
      }
    }
  }
  return col;
}

// ------------------------------------------------------------
// 10: FRACTAL CATHEDRAL (3D raymarched lit folded crystal architecture)
// ------------------------------------------------------------
const mat2 CATHEDRAL_FIXED_ROT = mat2(0.94923542, -0.31456656, 0.31456656, 0.94923542);

float cathedralMap(vec3 pos, float t, mat2 foldRot, out float trapOut) {
  vec3 q = pos;
  q.z = mod(q.z + 2.2, 4.4) - 2.2;
  q.xy = rot2(pos.z * 0.12 + t * 0.08) * q.xy;
  q.xy = mod(q.xy + 1.9, 3.8) - 1.9;

  float scale = 1.0;
  float trap = 1e5;

  for (int i = 0; i < 4; i++) {
    q = abs(q) - vec3(0.62, 0.54, 0.68);
    q.xz = foldRot * q.xz;
    q.xy = CATHEDRAL_FIXED_ROT * q.xy;
    q *= 1.52;
    scale *= 1.52;
    trap = min(trap, dot(q.xy, q.xy));
  }

  trapOut = sqrt(trap);
  float box = length(max(abs(q) - vec3(0.45), 0.0)) - 0.08;
  float cutout = 0.52 - length(pos.xy);
  return max(box / scale, cutout * 0.35);
}

vec3 renderFractalCathedral(vec2 p, float t, float detail, float sub, float mid, float high, float audioPhase) {
  vec3 ro = vec3(0.18 * sin(t * 0.25), 0.15 * cos(t * 0.21), t * (0.95 + detail * 0.45));
  vec3 rd = normalize(vec3(p, 1.25));
  rd.xy = rot2(0.08 * sin(t * 0.18)) * rd.xy;

  // Hoist fold rotation matrix once per pixel instead of recomputing 160x inside march loop
  mat2 foldRot = rot2(0.38 + detail * 0.24 + 0.08 * sin(t * 0.25));

  float dist = 0.0;
  float trap = 0.0;
  bool hit = false;
  float glow = 0.0;

  for (int i = 0; i < 34; i++) {
    vec3 pos = ro + rd * dist;
    float d = cathedralMap(pos, t, foldRot, trap);
    if (d < 0.22) {
      glow += exp(-abs(d) * 24.0) * 0.032 * exp(-dist * 0.16);
    }
    if (d < 0.004) {
      hit = true;
      break;
    }
    dist += d * 0.72;
    if (dist > 13.5) break;
  }

  vec3 fogCol = uPalette[0] * 0.35 + uPalette[1] * 0.12;
  if (!hit) {
    return fogCol + samplePalette(0.55) * glow * (0.8 + sub * 0.6);
  }

  // 4-tap tetrahedron normal (33% fewer SDF evaluations than 6-tap central differences)
  vec3 pos = ro + rd * dist;
  const vec2 e = vec2(0.006, -0.006);
  float tmp;
  vec3 n = normalize(
    e.xyy * cathedralMap(pos + e.xyy, t, foldRot, tmp) +
    e.yyx * cathedralMap(pos + e.yyx, t, foldRot, tmp) +
    e.yxy * cathedralMap(pos + e.yxy, t, foldRot, tmp) +
    e.xxx * cathedralMap(pos + e.xxx, t, foldRot, tmp)
  );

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
float pearlsMap(vec3 pos, float t, float spacing, float sub, mat2 satRotXY, out float idOut) {
  vec3 p = pos;
  p.xy = rot2(pos.z * 0.07 + t * 0.12) * p.xy;

  // Offset XY by half a cell so pearl columns sit at (+/-spacing/2, +/-spacing/2),
  // leaving a wide-open central flight corridor along Z with zero camera collisions!
  p.xy += vec2(spacing * 0.5);
  vec3 cellId = floor((p + spacing * 0.5) / spacing);
  vec3 q = mod(p + spacing * 0.5, spacing) - spacing * 0.5;

  // Primary glossy crystal pearl (bounded radius <= 0.41)
  float mainRad = 0.36 + 0.03 * sin(t * 1.1 + cellId.x + cellId.z) + sub * 0.03;
  float dMain = length(q) - mainRad;

  // 6 tangent orbiting satellite pearls around cardinal axes (outer cluster <= 0.62)
  vec3 qs = q;
  qs.xz = rot2(t * 0.45 + cellId.y * 0.7) * qs.xz;
  qs.xy = satRotXY * qs.xy;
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

  float spacing = 2.25 - detail * 0.25;
  mat2 satRotXY = rot2(t * 0.32);

  float dist = 0.0;
  float pearlId = 0.0;
  bool hit = false;
  float halo = 0.0;

  for (int i = 0; i < 38; i++) {
    vec3 pos = ro + rd * dist;
    float d = pearlsMap(pos, t, spacing, sub, satRotXY, pearlId);
    if (d < 0.25) {
      halo += exp(-abs(d) * 20.0) * 0.020 * exp(-dist * 0.14);
    }
    if (d < 0.0025) {
      hit = true;
      break;
    }
    dist += d * 0.80;
    if (dist > 18.0) break;
  }

  vec3 spaceBg = uPalette[0] * 0.14;
  if (!hit) {
    return spaceBg + samplePalette(0.45 + 0.35 * (0.5 - 0.5 * cos(audioPhase * TAU))) * halo;
  }

  // 4-tap tetrahedron normal
  vec3 pos = ro + rd * dist;
  const vec2 e = vec2(0.004, -0.004);
  float tmp;
  vec3 n = normalize(
    e.xyy * pearlsMap(pos + e.xyy, t, spacing, sub, satRotXY, tmp) +
    e.yyx * pearlsMap(pos + e.yyx, t, spacing, sub, satRotXY, tmp) +
    e.yxy * pearlsMap(pos + e.yxy, t, spacing, sub, satRotXY, tmp) +
    e.xxx * pearlsMap(pos + e.xxx, t, spacing, sub, satRotXY, tmp)
  );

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
