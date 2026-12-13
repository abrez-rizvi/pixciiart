import type { DesignDefinition } from './types';

const PULSE_RINGS_FRAG = `#version 300 es
precision highp float;

in vec2 v_uv;
out vec4 fragColor;

uniform float u_time;
uniform vec2 u_resolution;
uniform vec4 u_pointer;
uniform vec4 u_ripples[4];
uniform vec3 u_bg;
uniform vec3 u_cyan;
uniform vec3 u_violet;
uniform vec3 u_core;
uniform float u_ringRadius;
uniform float u_waveFreq;

void main() {
  float aspect = u_resolution.x / max(1.0, u_resolution.y);
  vec2 p = vec2((v_uv.x - 0.5) * aspect, v_uv.y - 0.5);
  vec2 ptr = vec2((u_pointer.x - 0.5) * aspect, u_pointer.y - 0.5);

  float dPtr = length(p - ptr);
  float dist = length(p);
  float wave = sin(dist * u_waveFreq - u_time * 3.1 + sin(atan(p.y, p.x) * 4.0 + u_time));
  float ring = exp(-abs(dist - u_ringRadius - 0.04 * sin(u_time * 1.6)) * 16.0);
  float ptrPulse = u_pointer.z * exp(-dPtr * dPtr * 26.0) * 0.85;

  float rippleHit = 0.0;
  for (int i = 0; i < 4; i++) {
    vec4 rip = u_ripples[i];
    if (rip.w > 0.002) {
      vec2 rPos = vec2((rip.x - 0.5) * aspect, rip.y - 0.5);
      float rDist = length(p - rPos);
      float front = rip.z * 0.65;
      rippleHit += rip.w * exp(-abs(rDist - front) * 32.0) * 0.65;
    }
  }

  float energy = clamp(
    0.45 * smoothstep(-0.2, 0.9, wave) * exp(-dist * 1.4) + ring * 0.9 + ptrPulse + rippleHit,
    0.0,
    1.0
  );
  vec3 col = u_bg
    + u_cyan * pow(energy, 1.1)
    + u_violet * max(0.0, sin(p.x * 5.0 + u_time)) * energy * 0.45
    + u_core * pow(energy, 3.0) * 0.7;

  fragColor = vec4(col, energy);
}
`;

const pulseRingsDesign: DesignDefinition = {
  id: 'pulse-rings',
  name: 'Pulse Rings',
  description: 'Custom GLSL radial wave rings reacting to pointer ripples and active palette.',
  kind: 'glsl',
  order: 1,
  spec: {
    source: {
      type: 'glsl',
      fragmentShader: PULSE_RINGS_FRAG,
    },
    ascii: {
      colorMix: 0.82,
    },
  },
  params: [
    {
      key: 'u_ringRadius',
      label: 'Ring Radius',
      min: 0.12,
      max: 0.44,
      step: 0.01,
      defaultValue: 0.28,
    },
    {
      key: 'u_waveFreq',
      label: 'Wave Freq',
      min: 6,
      max: 32,
      step: 1,
      defaultValue: 18,
      format: (v) => String(Math.round(v)),
    },
  ],
};

export default pulseRingsDesign;
