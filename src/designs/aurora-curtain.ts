import type { DesignDefinition } from './types';

const AURORA_CURTAIN_FRAG = `#version 300 es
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

uniform float u_folds;
uniform float u_shimmer;
uniform float u_elevation;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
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
  for (int i = 0; i < 4; i++) {
    v += a * noise2(p);
    p *= 2.04;
    a *= 0.5;
  }
  return v;
}

void main() {
  float aspect = u_resolution.x / max(1.0, u_resolution.y);
  vec2 uv = v_uv;
  float t = u_time * u_shimmer;

  float ptrShimmer = 0.0;
  if (u_pointer.z > 0.5) {
    vec2 dp = (uv - u_pointer.xy) * vec2(aspect, 1.0);
    float d = length(dp);
    ptrShimmer = exp(-d * d * 22.0);
    uv.y += sin(uv.x * 18.0 - t * 3.0) * ptrShimmer * 0.025;
  }

  float rippleShimmer = 0.0;
  for (int i = 0; i < 4; i++) {
    vec4 rip = u_ripples[i];
    if (rip.w > 0.002) {
      vec2 rd = (uv - rip.xy) * vec2(aspect, 1.0);
      float d = length(rd);
      float ring = exp(-pow((d - rip.z * 0.55) * 18.0, 2.0)) * rip.w;
      rippleShimmer += ring * 0.65;
    }
  }

  // Horizon mountain silhouette at bottom ~16% of canvas
  float mountainH = 0.13
    + 0.045 * sin(uv.x * 5.2 + 0.6)
    + 0.022 * fbm(vec2(uv.x * 11.0, 2.5));
  float inSky = smoothstep(mountainH - 0.005, mountainH + 0.006, uv.y);
  float inWater = 1.0 - smoothstep(mountainH - 0.035, mountainH - 0.015, uv.y);

  // Layer 4 folded aurora curtains
  vec3 auroraCol = vec3(0.0);
  float auroraEnergy = 0.0;

  for (int i = 0; i < 4; i++) {
    float fi = float(i);
    float depth = 1.0 + fi * 0.35;
    float x = uv.x * u_folds * depth + fi * 1.4;
    float foldWave = 0.08 * sin(x * 1.7 + t * 0.48 + fi)
      + 0.05 * cos(x * 3.1 - t * 0.32 - fi * 1.9)
      + (fbm(vec2(x * 0.9 + t * 0.18, fi * 2.1)) - 0.5) * 0.16;

    float baseEdge = u_elevation - 0.14 + fi * 0.065 + foldWave;
    float relY = uv.y - baseEdge;

    // Bright crisp ionized lower hem, sweeping upward smoothly
    float hem = exp(-pow(relY / 0.024, 2.0)) * step(-0.04, relY);
    float verticalVeil = smoothstep(-0.015, 0.03, relY) * exp(-max(0.0, relY) * (2.4 + fi * 0.55));

    // Vertical geomagnetic ray striations
    float rayPos = x * 6.5 + sin(x * 2.2 + t * 0.7) * 1.8;
    float rays = 0.42 + 0.58 * pow(noise2(vec2(rayPos, t * 0.45 + fi)), 1.6);

    float layerAmp = (hem * 0.68 + verticalVeil * 0.58) * rays * (0.85 - fi * 0.12);
    vec3 layerHue = mix(u_mint, u_cyan, smoothstep(0.02, 0.14, relY));
    layerHue = mix(layerHue, u_violet, smoothstep(0.11, 0.34, relY));
    layerHue += u_core * pow(max(0.0, hem * rays), 2.5) * 0.34;

    auroraCol += layerHue * layerAmp;
    auroraEnergy += layerAmp * 0.72;
  }

  // Twinkling polar starfield in sky void
  vec2 starGrid = uv * vec2(aspect, 1.0) * 64.0;
  float starHash = hash21(floor(starGrid));
  float starDot = smoothstep(0.22, 0.02, length(fract(starGrid) - 0.5));
  float starTwinkle = 0.6 + 0.4 * sin(t * 2.4 + starHash * 50.0);
  float stars = step(0.988, starHash) * starDot * starTwinkle * smoothstep(0.22, 0.65, uv.y) * 0.58;

  // Faint water reflection along very bottom strip
  float reflWaves = 0.55 + 0.45 * sin(uv.y * 145.0 + sin(uv.x * 26.0 + t * 2.2));
  float waterGlow = (0.18 + 0.24 * reflWaves) * inWater * (0.35 + 0.65 * sin(uv.x * 3.14159));

  float rawSky = auroraEnergy + stars + (ptrShimmer * 0.25 + rippleShimmer * 0.65) * inSky;
  float energy = clamp(rawSky * inSky + waterGlow * 0.65, 0.0, 1.0);

  vec3 col = u_bg;
  col += auroraCol * inSky;
  col += u_core * stars * inSky * 0.75;
  col += mix(u_cyan, u_violet, 0.45) * (ptrShimmer * 0.22 + rippleShimmer * 0.55) * inSky;
  col += mix(u_cobalt, u_mint, 0.55) * waterGlow * 0.65;
  col = mix(u_bg, col, smoothstep(0.02, 0.09, energy));

  fragColor = vec4(col, energy);
}
`;

const auroraCurtainDesign: DesignDefinition = {
  id: 'aurora-curtain',
  name: 'Aurora Curtain',
  description: 'Folding geomagnetic borealis curtains over a dark ridge and twinkling starfield.',
  kind: 'glsl',
  order: 7,
  defaultView: 'amalgamation',
  spec: {
    source: {
      type: 'glsl',
      fragmentShader: AURORA_CURTAIN_FRAG,
    },
    palette: {
      background: '#02050c',
      cyan: '#28d7ff',
      mint: '#2effa1',
      cobalt: '#1e3fa8',
      violet: '#b44dff',
      core: '#ebfff8',
      asciiLow: '#113a3f',
      asciiHigh: '#6affd0',
    },
    crt: {
      bloomStrength: 0.84,
      scanlines: 0.34,
      curvature: 0.042,
    },
    ascii: {
      colorMix: 0.9,
      edgeThreshold: 0.24,
    },
  },
  params: [
    { key: 'u_folds', label: 'Curtain Folds', min: 1.5, max: 6.0, step: 0.1, defaultValue: 3.2 },
    { key: 'u_shimmer', label: 'Shimmer', min: 0.2, max: 2.2, step: 0.05, defaultValue: 1.0 },
    { key: 'u_elevation', label: 'Elevation', min: 0.25, max: 0.68, step: 0.02, defaultValue: 0.46 },
  ],
};

export default auroraCurtainDesign;
