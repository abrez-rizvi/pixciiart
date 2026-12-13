import type { DesignDefinition } from './types';

const EVENT_HORIZON_FRAG = `#version 300 es
precision highp float;

in vec2 v_uv;
out vec4 fragColor;

uniform float u_time;
uniform vec2 u_resolution;
uniform vec4 u_pointer;
uniform vec4 u_ripples[4];

uniform vec3 u_bg;
uniform vec3 u_cyan;    // amber-gold mid plasma
uniform vec3 u_mint;    // hot solar yellow-gold
uniform vec3 u_cobalt;  // redshifted crimson ember
uniform vec3 u_violet;  // deep outer dust crimson
uniform vec3 u_core;    // white-hot photon core

uniform float u_spin;
uniform float u_tilt;
uniform float u_horizon;

float hash21(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 34.12);
  return fract(p.x * p.y);
}

float noise2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
  for (int i = 0; i < 4; i++) {
    v += a * noise2(p);
    p = rot * p * 2.04;
    a *= 0.5;
  }
  return v;
}

float sampleDiskStrata(float radius, float angle, float speed, float doppler) {
  float safeR = max(0.08, radius);
  float omega = speed / pow(safeR * 3.0, 1.15);
  float sheared = angle + u_time * omega;

  // Seamless periodic azimuthal sampling via cos/sin projections
  vec2 swirl = vec2(cos(sheared) * 1.45, sin(sheared) * 1.45) + vec2(safeR * 8.5, -safeR * 6.0);
  float f1 = fbm(swirl * 1.6);
  float f2 = fbm(swirl * 3.6 + vec2(f1 * 1.8, -u_time * 0.2));
  float streaks = 0.5 + 0.5 * sin(radius * 62.0 - u_time * 2.0 + f1 * 6.28318);

  return clamp((0.36 + 0.64 * f2) * (0.62 + 0.38 * streaks) * doppler, 0.0, 1.8);
}

void main() {
  float aspect = u_resolution.x / max(1.0, u_resolution.y);
  vec2 p = vec2((v_uv.x - 0.5) * aspect, v_uv.y - 0.5);

  // Subtle pointer gravitational deflection
  float ptrGlow = 0.0;
  if (u_pointer.z > 0.5) {
    vec2 ptr = vec2((u_pointer.x - 0.5) * aspect, u_pointer.y - 0.5);
    vec2 dp = p - ptr;
    float d = length(dp);
    float infl = exp(-d * d * 28.0);
    vec2 dir = d > 0.001 ? dp / d : vec2(0.0);
    p -= dir * infl * 0.025;
    ptrGlow = infl * 0.28;
  }

  // Click gravitational wave ripples
  float rippleGlow = 0.0;
  for (int i = 0; i < 4; i++) {
    vec4 rip = u_ripples[i];
    if (rip.w > 0.002) {
      vec2 rp = vec2((rip.x - 0.5) * aspect, rip.y - 0.5);
      vec2 rd = p - rp;
      float rDist = length(rd);
      float front = rip.z * 0.6;
      float wave = exp(-pow((rDist - front) * 20.0, 2.0)) * rip.w;
      vec2 dir = rDist > 0.001 ? rd / rDist : vec2(0.0);
      p -= dir * wave * 0.028;
      rippleGlow += wave * 0.55;
    }
  }

  float r = length(p);
  float rh = u_horizon;
  float shadowMask = smoothstep(rh * 0.96, rh * 1.03, r);

  // Relativistic Doppler shift: left limb approaches (boosted white-gold), right recedes (crimson)
  float dopplerX = clamp(-p.x / max(0.15, rh * 2.1), -1.0, 1.0);
  float doppler = mix(0.62, 1.48, 0.5 + 0.5 * dopplerX);
  float ang = atan(p.y, p.x);

  // 1. Far-side gravitationally lensed upper & lower photon arches (behind black hole shadow)
  float archUpperR = rh * 1.14 + 0.03 * u_tilt;
  float archLowerR = rh * 1.08 + 0.015 * u_tilt;
  float isTop = smoothstep(-0.08, 0.14, p.y);
  float upperEnv = exp(-pow((r - archUpperR) / (rh * 0.36), 2.0)) * isTop;
  float lowerEnv = exp(-pow((r - archLowerR) / (rh * 0.22), 2.0)) * (1.0 - isTop);
  float archField = sampleDiskStrata(r * 1.15, ang + 1.57, u_spin * 0.85, doppler);
  float archEnergy = (upperEnv * 0.92 + lowerEnv * 0.62) * archField * shadowMask;

  // 2. Razor-sharp Einstein photon ring right outside the horizon
  float photonDist = abs(r - rh * 1.03);
  float photonRing = exp(-pow(photonDist / (rh * 0.036), 2.0)) * (0.84 + 0.34 * dopplerX) * shadowMask;
  float innerRim = exp(-pow(abs(r - rh * 1.008) / (rh * 0.018), 2.0)) * shadowMask;

  // 3. Tilted equatorial accretion disk (front half wraps slightly forward across shadow center)
  float tilt = max(0.08, u_tilt);
  float frontArcOffset = -0.045 * tilt * smoothstep(rh * 1.5, 0.0, abs(p.x));
  float diskY = p.y - frontArcOffset;
  vec2 diskUv = vec2(p.x, diskY / tilt);
  float diskR = length(diskUv);
  float diskAng = atan(diskUv.y, diskUv.x);

  // Tapered disk envelope extending outward cleanly into ASCII/pixel dust
  float diskInnerCut = smoothstep(rh * 0.98, rh * 1.22, diskR);
  float diskRadial = exp(-max(0.0, diskR - rh * 1.18) * 3.8) * diskInnerCut;
  float diskBand = exp(-pow(diskY / (0.024 + 0.042 * diskRadial), 2.0));
  float diskPlasma = sampleDiskStrata(diskR, diskAng, u_spin, doppler);

  // Front half (diskUv.y <= 0.08) crosses IN FRONT of the black hole shadow; rear half stays behind shadow
  float frontHalfMask = 1.0 - smoothstep(-0.04, 0.08, diskUv.y);
  float depthOcclusion = mix(shadowMask, 1.0, frontHalfMask);
  float diskEnergy = diskRadial * (0.48 + 0.62 * diskBand) * diskPlasma * depthOcclusion;

  // Outer diffuse accretion veil (feeds outer ASCII & Bayer pixel fringes)
  float outerDiskR = length(vec2(p.x * 0.88, diskY / (tilt * 1.55)));
  float outerVeil = exp(-pow((outerDiskR - rh * 2.2) / (rh * 1.35), 2.0))
    * (0.35 + 0.65 * fbm(vec2(diskAng * 2.2 + u_time * u_spin * 0.22, outerDiskR * 6.5)))
    * depthOcclusion * 0.34;

  // Lensed background stars (strictly outside shadow) & orbiting ember sparks (outside horizon)
  vec2 starUv = v_uv * vec2(aspect, 1.0) * 58.0;
  vec2 starId = floor(starUv);
  vec2 starLocal = fract(starUv) - 0.5;
  float starRand = hash21(starId);
  float starShape = smoothstep(0.24, 0.02, length(starLocal));
  float twinkle = 0.65 + 0.35 * sin(u_time * 3.0 + starRand * 40.0);
  float stars = step(0.984, starRand) * starShape * twinkle * smoothstep(rh * 1.35, rh * 2.3, r) * 0.58;

  // Spark particles orbiting in outer mid-band (keep shadow interior free of blocky sparks)
  float sparkTheta = floor((diskAng + 3.14159) * 16.0 + u_time * u_spin * 3.0);
  float sparkRad = floor(diskR * 30.0);
  float sparkHash = hash21(vec2(sparkTheta, sparkRad));
  float sparkMask = step(0.972, sparkHash) * diskRadial * shadowMask * 0.62;

  // Combine total energy cleanly while protecting black shadow core
  float rawEnergy = archEnergy + diskEnergy * 1.08 + photonRing * 1.12 + innerRim * 0.9 + outerVeil + stars + sparkMask;
  rawEnergy += (ptrGlow + rippleGlow) * smoothstep(rh * 0.95, rh * 1.35, r);

  float energy = clamp(rawEnergy, 0.0, 1.0);

  // Black hole interior stays void black except where bright front disk plasma crosses in front
  float shadowInteriorGuard = mix(clamp(diskEnergy * 1.7, 0.0, 1.0), 1.0, shadowMask);
  energy *= shadowInteriorGuard;

  // Thermal color ramp: deep crimson ember -> burnt amber -> hot solar gold -> white-hot core
  float heat = clamp(rawEnergy * (0.76 + 0.34 * doppler), 0.0, 1.35);
  vec3 col = u_bg;
  col = mix(col, u_violet, smoothstep(0.03, 0.24, heat));
  col = mix(col, u_cobalt, smoothstep(0.14, 0.44, heat) * (1.0 - 0.35 * dopplerX));
  col = mix(col, u_cyan, smoothstep(0.28, 0.68, heat));
  col = mix(col, u_mint, smoothstep(0.55, 0.95, heat));
  col += u_core * pow(max(0.0, photonRing * 0.92 + diskEnergy * 0.78), 2.5) * 0.50 * shadowInteriorGuard;
  col += u_mint * (stars + sparkMask) * 0.6;
  col = mix(u_bg, col, smoothstep(0.015, 0.07, energy));

  fragColor = vec4(col, energy);
}
`;

const eventHorizonDesign: DesignDefinition = {
  id: 'event-horizon',
  name: 'Event Horizon',
  description: 'Relativistic black hole shadow with lensed photon ring and Doppler-shifted disk.',
  kind: 'glsl',
  order: 2,
  defaultView: 'amalgamation',
  spec: {
    source: {
      type: 'glsl',
      fragmentShader: EVENT_HORIZON_FRAG,
    },
    palette: {
      background: '#050203',
      cyan: '#ff962e',
      mint: '#ffd466',
      cobalt: '#c4321a',
      violet: '#6e1028',
      core: '#fff7e6',
      asciiLow: '#4a170c',
      asciiHigh: '#ffb554',
    },
    ascii: {
      ramp: '@#%8W*+=-:.',
      colorMix: 0.9,
      edgeThreshold: 0.24,
      dustAmount: 0.45,
    },
    pixel: {
      pixelSize: 6,
      ditherStrength: 0.95,
    },
    crt: {
      bloomStrength: 0.9,
      bloomThreshold: 0.44,
      scanlines: 0.38,
      chromaticAberration: 0.46,
      curvature: 0.052,
    },
  },
  params: [
    { key: 'u_spin', label: 'Spin Speed', min: 0.1, max: 2.5, step: 0.05, defaultValue: 1.0 },
    { key: 'u_tilt', label: 'Disk Tilt', min: 0.08, max: 0.46, step: 0.02, defaultValue: 0.22 },
    { key: 'u_horizon', label: 'Horizon Size', min: 0.12, max: 0.28, step: 0.01, defaultValue: 0.19 },
  ],
};

export default eventHorizonDesign;
