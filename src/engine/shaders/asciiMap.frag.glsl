#version 300 es
precision highp float;

in vec2 v_uv;
out vec4 fragColor;

uniform sampler2D u_sourceTex;
uniform sampler2D u_fontAtlasTex;
uniform float u_cols;
uniform float u_rows;
uniform float u_time;

uniform int u_rampChars[32];
uniform int u_rampLen;
uniform float u_edgeThreshold;
uniform float u_flickerRate;
uniform float u_flickerAmount;
uniform float u_dustAmount;
uniform float u_colorMix;

uniform vec3 u_bg;
uniform vec3 u_asciiLow;
uniform vec3 u_asciiHigh;
uniform vec3 u_core;

float hash21(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 19.19);
  return fract(p.x * p.y);
}

float cellLumFromSample(vec4 s) {
  vec3 rel = max(vec3(0.0), s.rgb - u_bg);
  float percLum = dot(rel, vec3(0.26, 0.62, 0.12));
  float peakCh = max(rel.r, max(rel.g, rel.b));
  float rawLum = mix(percLum, peakCh, 0.30);
  return clamp(max(rawLum, s.a * 0.62), 0.0, 1.35);
}

float sampleLum(vec2 uv) {
  return cellLumFromSample(texture(u_sourceTex, clamp(uv, 0.001, 0.999)));
}

vec4 sampleCell(vec2 center, float dx, float dy) {
  vec2 off = vec2(dx * 0.24, dy * 0.24);
  vec4 s0 = texture(u_sourceTex, clamp(center + vec2(-off.x, -off.y), 0.001, 0.999));
  vec4 s1 = texture(u_sourceTex, clamp(center + vec2( off.x, -off.y), 0.001, 0.999));
  vec4 s2 = texture(u_sourceTex, clamp(center + vec2(-off.x,  off.y), 0.001, 0.999));
  vec4 s3 = texture(u_sourceTex, clamp(center + vec2( off.x,  off.y), 0.001, 0.999));
  vec4 avgS = (s0 + s1 + s2 + s3) * 0.25;
  vec4 maxS = max(max(s0, s1), max(s2, s3));
  return mix(avgS, maxS, 0.34);
}

int pickDustChar(float h) {
  // Printable ASCII indices relative to 32:
  // '.'=14, ','=12, ';'=27, ':'=26, '\''=7, '*'=10, '+'=11
  float r = fract(h * 17.31);
  if (r < 0.28) return 14;
  if (r < 0.48) return 12;
  if (r < 0.62) return 26;
  if (r < 0.74) return 27;
  if (r < 0.84) return 7;
  if (r < 0.93) return 10;
  return 11;
}

float sampleGlyph(int charIdx, vec2 localUv) {
  int safeIdx = clamp(charIdx, 0, 94);
  int col = safeIdx % 16;
  int row = safeIdx / 16;
  vec2 safeLocal = clamp(localUv, vec2(0.03), vec2(0.97));
  vec2 atlasUv = (vec2(float(col), float(row)) + safeLocal) / vec2(16.0, 6.0);
  return texture(u_fontAtlasTex, atlasUv).a;
}

void main() {
  // Top-down screen grid coordinates (row 0 = top)
  vec2 gridUv = vec2(v_uv.x, 1.0 - v_uv.y);
  vec2 gridSize = vec2(max(1.0, u_cols), max(1.0, u_rows));
  vec2 cell = floor(gridUv * gridSize);
  vec2 localUv = fract(gridUv * gridSize);

  vec2 cellCenterGlUv = vec2((cell.x + 0.5) / gridSize.x, 1.0 - (cell.y + 0.5) / gridSize.y);
  float dx = 1.0 / gridSize.x;
  float dy = 1.0 / gridSize.y;

  vec4 src = sampleCell(cellCenterGlUv, dx, dy);
  vec3 srcRel = max(vec3(0.0), src.rgb - u_bg);
  float lumC = cellLumFromSample(src);

  float lumR = sampleLum(cellCenterGlUv + vec2(dx, 0.0));
  float lumL = sampleLum(cellCenterGlUv - vec2(dx, 0.0));
  float lumUp = sampleLum(cellCenterGlUv + vec2(0.0, dy));
  float lumDown = sampleLum(cellCenterGlUv - vec2(0.0, dy));

  float gx = lumR - lumL;
  float gy = lumDown - lumUp; // screen-down positive
  float gradMag = length(vec2(gx, gy));

  float tStep = (u_flickerRate > 0.01) ? floor(u_time * u_flickerRate) : 0.0;
  float cellNoise = hash21(cell + tStep * 0.13);
  float activeBody = pow(smoothstep(0.045, 1.05, lumC), 0.92);
  float density = clamp(activeBody + (cellNoise - 0.5) * u_flickerAmount * smoothstep(0.05, 0.5, lumC), 0.0, 1.0);

  int charIdx = 0; // space
  bool isDust = false;

  if (density < 0.065) {
    // Sparse punctuation dust in low-luminance falloff halo
    float dustProb = smoothstep(0.014, 0.075, lumC) * u_dustAmount * 0.34;
    float dustHash = hash21(cell + floor(tStep * 0.4) * 0.37 + 19.4);
    if (dustHash < dustProb) {
      charIdx = pickDustChar(dustHash * 31.7);
      isDust = true;
      density = 0.16 + 0.16 * fract(dustHash * 9.1);
    }
  } else if (gradMag > u_edgeThreshold && density < 0.40) {
    // Directional contour characters along ribbon edges (/ \ | -)
    vec2 tang = vec2(-gy, gx);
    float ax = abs(tang.x);
    float ay = abs(tang.y);
    if (ax > ay * 2.1) {
      charIdx = 13; // '-' (45 - 32)
    } else if (ay > ax * 2.1) {
      charIdx = 92; // '|' (124 - 32)
    } else if (tang.x * tang.y < 0.0) {
      charIdx = 15; // '/' (47 - 32)
    } else {
      charIdx = 60; // '\' (92 - 32)
    }
  } else {
    // Luminance-mapped character from bright-to-dark ramp
    int len = clamp(u_rampLen, 2, 32);
    float rampPos = (1.0 - clamp(density, 0.0, 1.0)) * float(len - 1);
    int rampIdx = clamp(int(floor(rampPos + 0.5)), 0, len - 1);
    charIdx = u_rampChars[rampIdx];
  }

  float glyph = (charIdx == 0) ? 0.0 : sampleGlyph(charIdx, localUv);

  vec3 palCol = mix(u_asciiLow, u_asciiHigh, smoothstep(0.05, 0.76, density));
  palCol = mix(palCol, u_core, smoothstep(0.78, 1.0, density) * 0.62);

  float maxCh = max(0.001, max(srcRel.r, max(srcRel.g, srcRel.b)));
  vec3 hueNorm = srcRel / maxCh;
  float lumaNorm = dot(hueNorm, vec3(0.26, 0.62, 0.12));
  vec3 vividHue = clamp(mix(vec3(lumaNorm), hueNorm, 1.22), 0.0, 1.0);
  vec3 trueSrcCol = vividHue * mix(0.45, 1.28, smoothstep(0.06, 0.95, lumC));
  trueSrcCol = mix(trueSrcCol, u_core, smoothstep(0.88, 1.18, lumC) * 0.42);

  vec3 glyphColor = mix(palCol, trueSrcCol, clamp(u_colorMix, 0.0, 1.0));
  if (isDust) {
    glyphColor = mix(u_asciiLow, u_asciiHigh, 0.45) * 0.75;
  }

  // Compensate for ~70% empty cell area with luminous glyph ink + subtle tinted cell halo
  float inkGain = 0.95 + 1.05 * density;
  float cellHalo = smoothstep(0.14, 0.96, density) * 0.20 + smoothstep(0.68, 1.0, density) * 0.14;
  vec3 outRgb = u_bg + glyphColor * glyph * inkGain + glyphColor * cellHalo * (0.45 + 0.55 * (1.0 - glyph));

  fragColor = vec4(outRgb, clamp(density, 0.0, 1.0));
}
