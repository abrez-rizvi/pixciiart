import type { DesignDefinition } from './types';

const LISSAJOUS_SCOPE_FRAG = `#version 300 es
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

uniform float u_freqX;
uniform float u_freqY;
uniform float u_phaseSpeed;

const int SEGMENTS = 84;
const float TWO_PI = 6.2831853;

float sdSegment(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a;
  vec2 ba = b - a;
  float h = clamp(dot(pa, ba) / max(1e-6, dot(ba, ba)), 0.0, 1.0);
  return length(pa - ba * h);
}

vec2 evalKnot(float s, float phase, float rippleWarp) {
  float fx = max(1.0, floor(u_freqX + 0.5));
  float fy = max(1.0, floor(u_freqY + 0.5));
  float x = 0.36 * sin(fx * s + phase + rippleWarp * 0.25);
  float y = 0.31 * cos(fy * s + 0.35 * sin(phase * 0.5));
  return vec2(x, y);
}

void main() {
  float aspect = u_resolution.x / max(1.0, u_resolution.y);
  vec2 p = vec2((v_uv.x - 0.5) * aspect, v_uv.y - 0.5);

  // Magnetic beam warp around pointer
  float ptrInfl = 0.0;
  if (u_pointer.z > 0.5) {
    vec2 ptr = vec2((u_pointer.x - 0.5) * aspect, u_pointer.y - 0.5);
    vec2 dp = p - ptr;
    float dPtr = length(dp);
    ptrInfl = exp(-dPtr * dPtr * 24.0);
    p -= (dPtr > 0.001 ? dp / dPtr : vec2(0.0)) * ptrInfl * 0.032;
  }

  float rippleWarp = 0.0;
  float rippleRing = 0.0;
  for (int i = 0; i < 4; i++) {
    vec4 rip = u_ripples[i];
    if (rip.w > 0.002) {
      vec2 rp = vec2((rip.x - 0.5) * aspect, rip.y - 0.5);
      float d = length(p - rp);
      float front = rip.z * 0.58;
      float w = exp(-pow((d - front) * 24.0, 2.0)) * rip.w;
      rippleWarp += w * 1.4;
      rippleRing += w * 0.5;
    }
  }

  float phase = u_time * u_phaseSpeed;
  float beamPos = fract(u_time * 0.24);

  float minD = 10.0;
  float beamAura = 0.0;
  vec2 prev = evalKnot(0.0, phase, rippleWarp);
  for (int i = 1; i <= SEGMENTS; i++) {
    float frac = float(i) / float(SEGMENTS);
    float s = frac * TWO_PI;
    vec2 next = evalKnot(s, phase, rippleWarp);
    float d = sdSegment(p, prev, next);
    minD = min(minD, d);

    // Electron beam persistence tail around beamPos (wrapping cleanly 0..1)
    float tail = fract(beamPos - frac);
    float persistence = exp(-tail * 3.8);
    beamAura = max(beamAura, exp(-d * 52.0) * (0.45 + 0.75 * persistence));
    prev = next;
  }

  // Oscilloscope center crosshair & subdivision graticule (feeds subtle ASCII markings)
  float axisX = exp(-abs(p.y) * 260.0) * step(abs(p.x), 0.44);
  float axisY = exp(-abs(p.x) * 260.0) * step(abs(p.y), 0.36);
  float ticksX = exp(-abs(p.y) * 95.0) * exp(-abs(fract(p.x * 10.0) - 0.5) * 45.0) * step(abs(p.x), 0.44);
  float ticksY = exp(-abs(p.x) * 95.0) * exp(-abs(fract(p.y * 10.0) - 0.5) * 45.0) * step(abs(p.y), 0.36);
  float graticule = clamp(max(max(axisX, axisY), max(ticksX, ticksY)) * 0.28, 0.0, 0.28);

  // Travelling hot electron head dot
  vec2 headPos = evalKnot(beamPos * TWO_PI, phase, rippleWarp);
  float headDot = exp(-length(p - headPos) * 48.0);

  float coreBeam = exp(-minD * 145.0);
  float midHalo = exp(-minD * 34.0) * 0.54 + beamAura * 0.42;
  float outerHalo = exp(-minD * 12.0) * 0.24;

  float energy = clamp(
    coreBeam + midHalo + outerHalo + headDot * 0.9 + graticule + ptrInfl * 0.35 + rippleRing,
    0.0,
    1.0
  );

  vec3 col = u_bg;
  col += u_cobalt * (outerHalo + graticule * 1.4);
  col += u_cyan * (midHalo * 0.92 + rippleRing * 0.55);
  col += u_mint * (coreBeam * 0.72 + beamAura * 0.45);
  col += u_violet * ptrInfl * 0.4;
  col += u_core * (pow(max(0.0, coreBeam), 1.6) * 0.85 + headDot * 0.9);
  col = mix(u_bg, col, smoothstep(0.015, 0.08, energy));

  fragColor = vec4(col, energy);
}
`;

const lissajousScopeDesign: DesignDefinition = {
  id: 'lissajous-scope',
  name: 'Lissajous Scope',
  description: 'Phosphor vector oscilloscope harmonic knots with magnetic pointer warp.',
  kind: 'glsl',
  order: 6,
  defaultView: 'amalgamation',
  spec: {
    source: {
      type: 'glsl',
      fragmentShader: LISSAJOUS_SCOPE_FRAG,
    },
    palette: {
      background: '#02080a',
      cyan: '#24ffe6',
      mint: '#8cffd9',
      cobalt: '#12738c',
      violet: '#58b8ff',
      core: '#f0ffff',
      asciiLow: '#0e3c42',
      asciiHigh: '#75fff0',
    },
    crt: {
      bloomStrength: 0.88,
      scanlines: 0.44,
      curvature: 0.058,
      chromaticAberration: 0.34,
    },
    ascii: {
      colorMix: 0.78,
      edgeThreshold: 0.22,
    },
  },
  params: [
    {
      key: 'u_freqX',
      label: 'Freq X',
      min: 1,
      max: 7,
      step: 1,
      defaultValue: 3,
      format: (v) => String(Math.round(v)),
    },
    {
      key: 'u_freqY',
      label: 'Freq Y',
      min: 1,
      max: 7,
      step: 1,
      defaultValue: 4,
      format: (v) => String(Math.round(v)),
    },
    {
      key: 'u_phaseSpeed',
      label: 'Phase Drift',
      min: 0.0,
      max: 2.0,
      step: 0.05,
      defaultValue: 0.45,
    },
  ],
};

export default lissajousScopeDesign;
