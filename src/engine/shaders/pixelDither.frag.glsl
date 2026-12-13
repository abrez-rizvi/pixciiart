#version 300 es
precision highp float;

in vec2 v_uv;
out vec4 fragColor;

uniform sampler2D u_sourceTex;
uniform vec2 u_resolution;
uniform float u_dpr;
uniform float u_time;

uniform float u_pixelSize;
uniform float u_ditherStrength;
uniform int u_ditherMatrix;
uniform int u_colorSteps;
uniform float u_sparkIntensity;

uniform vec3 u_bg;
uniform vec3 u_core;

float hash21(vec2 p) {
  p = fract(p * vec2(234.34, 435.345));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}

float bayer2(ivec2 c) {
  int idx = (c.y & 1) * 2 + (c.x & 1);
  if (idx == 0) return 0.0 / 4.0 - 0.375;
  if (idx == 1) return 2.0 / 4.0 - 0.375;
  if (idx == 2) return 3.0 / 4.0 - 0.375;
  return 1.0 / 4.0 - 0.375;
}

const int BAYER4[16] = int[16](
   0,  8,  2, 10,
  12,  4, 14,  6,
   3, 11,  1,  9,
  15,  7, 13,  5
);

const vec2 CARDINAL[4] = vec2[4](
  vec2(1.0, 0.0),
  vec2(0.0, 1.0),
  vec2(-1.0, 0.0),
  vec2(0.0, -1.0)
);

float bayer4(ivec2 c) {
  int idx = (c.y & 3) * 4 + (c.x & 3);
  return (float(BAYER4[idx]) + 0.5) / 16.0 - 0.5;
}

vec4 sampleBlock(vec2 blockCoord, float blockPx) {
  vec2 base = (blockCoord + 0.5) * blockPx;
  vec2 off = vec2(0.24 * blockPx);
  vec2 invRes = 1.0 / max(vec2(1.0), u_resolution);

  vec4 s0 = texture(u_sourceTex, clamp((base + vec2(-off.x, -off.y)) * invRes, 0.001, 0.999));
  vec4 s1 = texture(u_sourceTex, clamp((base + vec2( off.x, -off.y)) * invRes, 0.001, 0.999));
  vec4 s2 = texture(u_sourceTex, clamp((base + vec2(-off.x,  off.y)) * invRes, 0.001, 0.999));
  vec4 s3 = texture(u_sourceTex, clamp((base + vec2( off.x,  off.y)) * invRes, 0.001, 0.999));

  vec4 avgS = (s0 + s1 + s2 + s3) * 0.25;
  vec4 maxS = max(max(s0, s1), max(s2, s3));
  return mix(avgS, maxS, 0.42);
}

void main() {
  float blockPx = max(2.0, u_pixelSize * max(1.0, u_dpr));
  vec2 blockCoord = floor(gl_FragCoord.xy / blockPx);
  ivec2 iblock = ivec2(blockCoord);

  vec4 src = sampleBlock(blockCoord, blockPx);
  vec3 rel = max(vec3(0.0), src.rgb - u_bg);
  float lum = dot(rel, vec3(0.24, 0.64, 0.12));
  float energy = max(lum, src.a * 0.72);

  float dither = (u_ditherMatrix == 4) ? bayer4(iblock) : bayer2(iblock);
  float dBias = dither * u_ditherStrength;

  // Ordered checkerboard cutoff on outer ribbon falloff
  float falloffMask = step(0.14, energy + dBias * 0.21);

  // Quantize color channels with ordered dithering
  float steps = float(max(2, u_colorSteps));
  vec3 quant = floor(clamp(rel * 1.1, 0.0, 1.4) * steps + dBias * 0.85 + 0.5) / steps;
  vec3 pixelRgb = mix(u_bg, u_bg + quant, falloffMask);

  // Detached 1x1 & 2x2 square sparks drifting off energetic ribbon shoulders
  float sparkMask = 0.0;
  vec3 sparkCol = vec3(0.0);
  if (u_sparkIntensity > 0.001) {
    // Sample neighborhood energy upstream/inward so sparks spawn around ribbons
    vec2 invRes = 1.0 / max(vec2(1.0), u_resolution);
    vec2 cellUv = (blockCoord + 0.5) * blockPx * invRes;
    float nearEnergy = 0.0;
    vec3 nearCol = vec3(0.0);
    for (int k = 0; k < 4; k++) {
      vec2 tapUv = clamp(cellUv + CARDINAL[k] * (blockPx * 3.5) * invRes, 0.001, 0.999);
      vec4 tap = texture(u_sourceTex, tapUv);
      float tl = dot(max(vec3(0.0), tap.rgb - u_bg), vec3(0.24, 0.64, 0.12));
      nearEnergy = max(nearEnergy, max(tl, tap.a * 0.7));
      nearCol = max(nearCol, max(vec3(0.0), tap.rgb - u_bg));
    }

    float spawnZone = smoothstep(0.08, 0.55, nearEnergy) * (1.0 - smoothstep(0.58, 0.95, energy));
    float tBucket = floor(u_time * 1.35);
    // Advect spark lookup slightly diagonally so sparks drift downstream & outward
    vec2 driftCoord = blockCoord - vec2(floor(u_time * 6.5), -floor(u_time * 4.2));
    float h = hash21(driftCoord + tBucket * 0.17);
    float lifePhase = fract(u_time * 1.35 + h * 7.0);
    float twinkle = smoothstep(0.0, 0.25, lifePhase) * (1.0 - smoothstep(0.65, 1.0, lifePhase));

    float densityThresh = mix(0.992, 0.935, clamp(u_sparkIntensity * 0.6, 0.0, 1.0));
    if (h > densityThresh && spawnZone > 0.08) {
      float strength = twinkle * spawnZone * u_sparkIntensity;
      sparkMask = clamp(strength * 1.25, 0.0, 1.0);
      sparkCol = mix(nearCol * 1.5, u_core, 0.48 + 0.45 * fract(h * 19.3)) * strength;
    } else {
      // Occasional 2x2 macro spark blocks
      vec2 bigCoord = floor(driftCoord * 0.5);
      float h2 = hash21(bigCoord + 91.7 + floor(u_time * 0.95) * 0.31);
      if (h2 > mix(0.997, 0.975, clamp(u_sparkIntensity * 0.5, 0.0, 1.0)) && spawnZone > 0.22) {
        float bigLife = sin(fract(u_time * 0.95 + h2 * 5.0) * 3.14159265);
        float strength = bigLife * spawnZone * u_sparkIntensity;
        sparkMask = clamp(strength, 0.0, 1.0);
        sparkCol = mix(nearCol * 1.4, u_core, 0.6) * strength;
      }
    }
  }

  pixelRgb += sparkCol;
  fragColor = vec4(pixelRgb, clamp(max(falloffMask * energy, sparkMask), 0.0, 1.0));
}
