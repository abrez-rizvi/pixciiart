import type { DesignDefinition } from './types';

const SEISMIC_TOPO_FRAG = `#version 300 es
precision highp float;

in vec2 v_uv;
out vec4 fragColor;

uniform float u_time;
uniform vec2 u_resolution;
uniform vec4 u_pointer;
uniform vec4 u_ripples[4];

uniform vec3 u_bg;
uniform vec3 u_cyan;
uniform vec3 u_mint;
uniform vec3 u_cobalt;
uniform vec3 u_violet;
uniform vec3 u_core;

uniform float u_contours;
uniform float u_scale;
uniform float u_drift;

float hash21(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 41.23);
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
    p = rot * p * 2.02;
    a *= 0.5;
  }
  return v;
}

float terrainHeight(vec2 p, float t, float ptrBump, float rippleBump) {
  vec2 q = vec2(
    fbm(p + vec2(t * 0.14, -t * 0.09)),
    fbm(p + vec2(-t * 0.11 + 5.2, t * 0.13 + 1.3))
  );
  float base = fbm(p + q * 1.45 - vec2(t * 0.08, 0.0));
  // Subtle dome falloff near screen corners so negative space breaks cleanly into ASCII
  float centerBias = 1.0 - 0.52 * dot(p / max(0.5, u_scale), p / max(0.5, u_scale));
  return clamp(base * 0.84 + centerBias * 0.28 + ptrBump + rippleBump, 0.0, 1.3);
}

void main() {
  float aspect = u_resolution.x / max(1.0, u_resolution.y);
  vec2 normP = vec2((v_uv.x - 0.5) * aspect, v_uv.y - 0.5);
  float t = u_time * u_drift;

  float ptrBump = 0.0;
  if (u_pointer.z > 0.5) {
    vec2 ptr = vec2((u_pointer.x - 0.5) * aspect, u_pointer.y - 0.5);
    float d = length(normP - ptr);
    ptrBump = exp(-d * d * 24.0) * 0.18;
  }

  float rippleBump = 0.0;
  float shockLine = 0.0;
  for (int i = 0; i < 4; i++) {
    vec4 rip = u_ripples[i];
    if (rip.w > 0.002) {
      vec2 rp = vec2((rip.x - 0.5) * aspect, rip.y - 0.5);
      float d = length(normP - rp);
      float front = rip.z * 0.62;
      float ring = exp(-pow((d - front) * 26.0, 2.0)) * rip.w;
      rippleBump += sin((d - front) * 32.0) * exp(-abs(d - front) * 14.0) * rip.w * 0.16;
      shockLine += ring * 0.8;
    }
  }

  float h = terrainHeight(normP * u_scale, t, ptrBump, rippleBump);

  // Anti-aliased iso-contours via analytic gradient width
  float band = h * u_contours;
  float fw = max(0.002, fwidth(band));
  float minorDist = abs(fract(band) - 0.5) / fw;
  float minorLine = 1.0 - smoothstep(0.45, 1.35, minorDist);

  float majorBand = h * (u_contours * 0.25);
  float majorFw = max(0.002, fwidth(majorBand));
  float majorDist = abs(fract(majorBand) - 0.5) / majorFw;
  float majorLine = 1.0 - smoothstep(0.65, 1.75, majorDist);

  // Elevation strata: low basins (ASCII) -> mid slopes (Bayer Pixel) -> ridges & lines (CRT)
  float basin = smoothstep(0.24, 0.45, h) * 0.22;
  float terrace = floor(h * 8.0) / 8.0;
  float midSlope = smoothstep(0.42, 0.82, terrace) * 0.44;
  float peakGlow = smoothstep(0.74, 1.05, h) * 0.36;

  float energy = clamp(
    basin + midSlope + minorLine * 0.52 + majorLine * 0.88 + peakGlow + shockLine,
    0.0,
    1.0
  );

  vec3 col = u_bg;
  col = mix(col, u_cobalt, smoothstep(0.22, 0.52, h) * 0.72);
  col = mix(col, u_cyan, smoothstep(0.44, 0.78, h) * 0.85);
  col = mix(col, u_mint, minorLine * 0.65 + smoothstep(0.68, 0.96, h) * 0.5);
  col = mix(col, u_core, clamp(majorLine * 0.92 + shockLine * 0.8, 0.0, 1.0));
  col += u_violet * shockLine * 0.55;
  col = mix(u_bg, col, smoothstep(0.03, 0.14, energy));

  fragColor = vec4(col, energy);
}
`;

const seismicTopoDesign: DesignDefinition = {
  id: 'seismic-topo',
  name: 'Seismic Topo',
  description: 'Animated topographic elevation slices with seismic shockwaves across pixel terraces.',
  kind: 'glsl',
  order: 4,
  defaultView: 'amalgamation',
  spec: {
    source: {
      type: 'glsl',
      fragmentShader: SEISMIC_TOPO_FRAG,
    },
    palette: {
      background: '#03060d',
      cyan: '#19e6ff',
      mint: '#a4ff3d',
      cobalt: '#2244cc',
      violet: '#ff2e88',
      core: '#f5fff0',
      asciiLow: '#11334d',
      asciiHigh: '#5ef2c8',
    },
    pixel: {
      pixelSize: 6,
      ditherStrength: 0.94,
    },
    ascii: {
      colorMix: 0.88,
      edgeThreshold: 0.26,
    },
    crt: {
      bloomStrength: 0.74,
      scanlines: 0.36,
      curvature: 0.044,
    },
  },
  params: [
    {
      key: 'u_contours',
      label: 'Contour Density',
      min: 6,
      max: 28,
      step: 1,
      defaultValue: 15,
      format: (v) => String(Math.round(v)),
    },
    { key: 'u_scale', label: 'Terrain Scale', min: 1.2, max: 4.8, step: 0.1, defaultValue: 2.5 },
    { key: 'u_drift', label: 'Drift Speed', min: 0.0, max: 2.0, step: 0.05, defaultValue: 0.55 },
  ],
};

export default seismicTopoDesign;
