export const WATER_VERT = /* glsl */ `#version 300 es
in vec2 aPosition;
in vec2 aUV;
out vec2 vUV;
uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;
void main() {
  mat3 mvp = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix;
  gl_Position = vec4((mvp * vec3(aPosition, 1.0)).xy, 0.0, 1.0);
  vUV = aUV;
}
`;

export const MAX_GUSTS = 8;
export const MAX_MARKS = 16;

export const WATER_FRAG = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUV;
out vec4 finalColor;

uniform vec2 uRes;
uniform vec2 uCam;
uniform float uZoom;
uniform float uTime;
uniform vec2 uWind;
uniform float uWindSpeed;
uniform vec2 uSwell;
uniform float uWaves;
uniform vec3 uDeep;
uniform vec3 uMid;
uniform vec3 uShallow;
uniform vec3 uFoam;
uniform vec3 uGlint;
uniform vec3 uGust;
uniform float uGlintAmt;
uniform vec4 uLandRect;
uniform float uMaxD;
uniform vec4 uGusts[${MAX_GUSTS}];
uniform vec4 uMarks[${MAX_MARKS}];
uniform float uMarkCount;
uniform float uDetail;
uniform sampler2D uLand;

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash12(i);
  float b = hash12(i + vec2(1.0, 0.0));
  float c = hash12(i + vec2(0.0, 1.0));
  float d = hash12(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float fbm3(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  mat2 m = mat2(1.6, 1.2, -1.2, 1.6);
  for (int i = 0; i < 3; i++) {
    v += a * vnoise(p);
    p = m * p;
    a *= 0.5;
  }
  return v / 0.875;
}

void main() {
  vec2 sp = vUV * uRes;
  vec2 wp = uCam + (sp - 0.5 * uRes) / uZoom;
  float t = uTime;

  // ---- distance to land (signed, + = water) --------------------------------
  vec2 luv = (wp - uLandRect.xy) / uLandRect.zw;
  float sd = (texture(uLand, luv).r - 0.5) * 2.0 * uMaxD;

  // ---- depth colour gradient ------------------------------------------------
  float big = fbm3(wp * 0.0009 + vec2(t * 0.004, -t * 0.003));
  float depth = smoothstep(0.0, 320.0, sd);
  float d2 = clamp(depth * (0.72 + 0.5 * big), 0.0, 1.0);
  vec3 col = mix(uShallow, uMid, smoothstep(0.0, 0.38, d2));
  col = mix(col, uDeep, smoothstep(0.38, 1.0, d2));

  // ---- wind ripples (anisotropic, travelling downwind) ----------------------
  vec2 wdir = uWind;
  vec2 wper = vec2(-wdir.y, wdir.x);
  vec2 q = vec2(dot(wp, wper), dot(wp, wdir));
  // Ripple coverage is patchy: streaky rippled lanes and glassy calm patches drift downwind.
  float covN = fbm3(vec2(q.x * 0.0017, q.y * 0.0009 - t * (0.03 + uWindSpeed * 0.035)) + 11.0);
  float cov = smoothstep(0.3, 0.72, covN);
  float rippleAmt = mix(0.22, 1.0, cov);
  vec2 rq = vec2(q.x * 0.0105, q.y * 0.021 - t * (0.35 + uWindSpeed * 0.4));
  float warp = vnoise(rq * 0.55 + t * 0.05);
  float r1 = fbm3(rq + warp * 1.4);
  float band = smoothstep(0.4, 0.64, r1);
  col = mix(col, mix(col * 0.935, col * 1.055, band), rippleAmt);
  // glassy calm water reflects a little more sky
  col = mix(col, col * 1.05 + uGlint * 0.02, (1.0 - cov) * 0.55 * smoothstep(40.0, 160.0, sd));
  float crest = smoothstep(0.03, 0.0, abs(r1 - 0.66)) * smoothstep(0.1, 0.7, depth) * cov;
  col += crest * 0.055 * (0.6 + 0.5 * uWindSpeed) * uDetail;

  // ---- swell ----------------------------------------------------------------
  if (uWaves > 0.0) {
    float sq = dot(wp, uSwell);
    float sx = dot(wp, vec2(-uSwell.y, uSwell.x));
    float warpS = fbm3(vec2(sx * 0.0035, sq * 0.002 - t * 0.02));
    float ph = sq / 300.0 * 6.2831853 - t * 1.15 + (warpS - 0.5) * 3.2;
    float sw = sin(ph);
    // broad light/dark faces of the swell
    col *= 1.0 + uWaves * (0.06 * sw + 0.05 * smoothstep(0.5, 1.0, sw));
    // thin broken foam lines just ahead of each crest
    vec2 cp0 = vec2(sx * 0.016, sq * 0.004);
    float capN = fbm3(cp0 + vec2(t * 0.05, 0.0));
    float line = smoothstep(0.07, 0.0, abs(sw - 0.95)) * smoothstep(0.45, 0.7, capN);
    col = mix(col, uFoam, line * 0.38 * min(uWaves, 1.2));
  }

  // ---- gusts: dark, densely rippled patches stretched downwind ------------
  float gsum = 0.0;
  float gfront = 0.0;
  for (int i = 0; i < ${MAX_GUSTS}; i++) {
    vec4 G = uGusts[i];
    if (G.z <= 0.0) continue;
    vec2 dv = wp - G.xy;
    float al = dot(dv, wdir), ac = dot(dv, wper);
    float d = length(vec2(ac, al * 0.72)) / G.z;
    if (d > 1.5) continue;
    float fi = float(i) * 7.13;
    // ragged, slowly morphing outline
    float edge = 0.62 + 0.55 * fbm3(vec2(ac, al) * 0.0075 + fi + t * 0.04);
    float core = 1.0 - smoothstep(0.25 * edge, edge, d);
    gsum += G.w * core;
    // the downwind leading edge is the crispest
    gfront += G.w * smoothstep(0.0, 0.5, al / G.z) * smoothstep(edge * 0.75, edge * 0.95, d) * (1.0 - smoothstep(edge * 0.95, edge * 1.08, d));
  }
  gsum = clamp(gsum, 0.0, 1.0);
  if (gsum > 0.001 || gfront > 0.001) {
    // fine "scratched" ripples across the wind, racing downwind
    float fine = vnoise(vec2(q.x * 0.08, q.y * 0.3 - t * 5.5));
    float fine2 = vnoise(vec2(q.x * 0.045 + 5.1, q.y * 0.17 - t * 3.6));
    float tex = smoothstep(0.35, 0.8, fine * 0.6 + fine2 * 0.5);
    float cp = vnoise(vec2(q.x * 0.02, q.y * 0.02 - t * 0.6));
    float fronts = 0.5 + 0.5 * sin(q.y * 0.32 - t * 7.0 + cp * 7.0 + sin(q.x * 0.04) * 1.5);
    float paws = smoothstep(0.55, 0.95, fronts) * smoothstep(0.3, 0.7, fine2);
    float amt = gsum * (0.42 + 0.3 * tex + 0.2 * paws) + clamp(gfront, 0.0, 1.0) * 0.22;
    col = mix(col, uGust, clamp(amt, 0.0, 0.85));
    // tiny bright ripple tops inside the gust
    col += uFoam * gsum * smoothstep(0.82, 0.97, fine) * 0.05 * uDetail;
  }

  // ---- sun glints: tiny twinkling sparkles riding the ripple crests ---------
  vec2 gp = wp + wdir * t * 6.0;
  float sparkle = 0.0;
  for (int k = 0; k < 2; k++) {
    float cell = k == 0 ? 15.0 : 9.0;
    vec2 cc = floor(gp / cell);
    vec2 ff = gp / cell - cc;
    float h = hash12(cc + float(k) * 41.0);
    vec2 o = vec2(hash12(cc + 17.1), hash12(cc + 31.7)) * 0.6 + 0.2;
    vec2 dd = (ff - o) * cell;
    float tw = pow(max(0.0, sin(t * (1.2 + h * 2.6) + h * 6.2831)), 14.0);
    // little four-point star
    float star = smoothstep(1.7, 0.2, length(dd)) + 0.6 * smoothstep(0.9, 0.0, abs(dd.x)) * smoothstep(4.0, 0.0, abs(dd.y)) + 0.6 * smoothstep(0.9, 0.0, abs(dd.y)) * smoothstep(4.0, 0.0, abs(dd.x));
    sparkle += tw * star * step(0.72, h);
    gp = gp * 1.31 + 7.7;
  }
  float sunMask = smoothstep(0.48, 0.78, big) * (0.25 + 0.75 * band) * (0.35 + 0.65 * cov) * smoothstep(20.0, 120.0, sd);
  col += uGlint * clamp(sparkle, 0.0, 1.2) * sunMask * uGlintAmt * (1.0 - gsum * 0.7) * uDetail * 0.9;

  // ---- shore foam -----------------------------------------------------------
  float foam = 0.0;
  if (sd < 80.0) {
    float nb = vnoise(wp * 0.03 + t * 0.12);
    float edge = smoothstep(3.0, 8.0, sd) * (1.0 - smoothstep(11.0 + nb * 8.0, 18.0 + nb * 12.0, sd));
    float wave = sin(sd * 0.16 - t * 1.7 + nb * 4.0);
    float lines = smoothstep(0.72, 0.96, wave) * (1.0 - smoothstep(18.0, 70.0, sd));
    foam = max(edge * 0.95, lines * 0.6 * (0.4 + nb));
  }

  // ---- foam around marks ----------------------------------------------------
  for (int i = 0; i < ${MAX_MARKS}; i++) {
    if (float(i) >= uMarkCount) break;
    vec4 M = uMarks[i];
    vec2 dv = wp - M.xy;
    float d = length(dv);
    if (d > M.z + 80.0) continue;
    float ang = atan(dv.y, dv.x);
    float wob = vnoise(vec2(ang * 2.0, t * 1.3) + float(i)) * 3.5;
    float ring = smoothstep(M.z + 7.0 + wob, M.z + 1.5, d) * smoothstep(M.z - 3.0, M.z + 0.5, d);
    float dw = dot(dv, uWind);
    float across = abs(dot(dv, wper));
    float trail = smoothstep(M.z * 1.2, 0.0, across) * smoothstep(0.0, 8.0, dw) * smoothstep(70.0, 12.0, dw);
    trail *= smoothstep(0.45, 0.8, vnoise(dv * 0.16 - wdir * t * 2.5));
    float pulse = smoothstep(M.z + 4.0 + M.w * 30.0, M.z + 1.0 + M.w * 30.0, d) * smoothstep(M.z + M.w * 30.0 - 6.0, M.z + M.w * 30.0, d);
    foam = max(foam, max(ring * 0.9, max(trail * 0.28, pulse * (1.0 - M.w) * 0.8)));
  }
  col = mix(col, uFoam, clamp(foam, 0.0, 1.0));

  finalColor = vec4(col, 1.0);
}
`;
