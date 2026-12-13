#version 300 es
precision highp float;

in vec2 v_uv;
out vec4 fragColor;

uniform sampler2D u_sourceTex;
uniform vec2 u_resolution;
uniform float u_dpr;
uniform float u_time;
uniform vec4 u_pointer;     // xy=uv, z=active, w=down
uniform vec4 u_ripples[4];  // xy=uv, z=age, w=strength

uniform vec3 u_bg;
uniform vec3 u_cyan;
uniform vec3 u_mint;
uniform vec3 u_cobalt;
uniform vec3 u_violet;
uniform vec3 u_core;

uniform float u_halftoneStrength;
uniform float u_halftoneScale;
uniform float u_hatchStrength;
uniform float u_inkStrength;
uniform float u_colorBands;
uniform float u_misregistration;
uniform float u_frameStep;
uniform float u_paperGrain;

float hash21(vec2 p) {
  p = fract(p * vec2(234.34, 435.345));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}

float luma(vec3 c) {
  return dot(c, vec3(0.2126, 0.7152, 0.0722));
}

mat2 rot2(float a) {
  float c = cos(a);
  float s = sin(a);
  return mat2(c, -s, s, c);
}

vec3 posterizeComic(vec3 col, float bands) {
  float b = max(2.0, floor(bands + 0.5));
  float lum = luma(col);
  if (lum < 0.001) return col;
  float scaled = clamp(lum, 0.0, 1.0) * b;
  float q = (floor(scaled) + smoothstep(0.28, 0.72, fract(scaled))) / b;
  // Slightly punch up highlights while holding crisp inked shadow floor
  float ratio = clamp(q / lum, 0.0, 2.2);
  vec3 graded = col * ratio;
  float mean = dot(graded, vec3(0.3333));
  graded = mix(vec3(mean), graded, 1.18);
  return clamp(graded, 0.0, 1.35);
}

void main() {
  vec2 res = max(vec2(1.0), u_resolution);
  vec2 texel = 1.0 / res;
  float safeDpr = max(0.5, u_dpr);

  // Subtle stepped frame boil for hand-drawn "animated on 2s" organic feel
  float boilTick = u_frameStep > 0.5 ? floor(u_time * u_frameStep) : floor(u_time * 12.0);
  vec2 boilJitter = (vec2(hash21(vec2(boilTick, 1.7)), hash21(vec2(boilTick, 9.3))) - 0.5) * 0.45 * texel;

  // Radial CMYK offset print misregistration + interactive ripple shockwave
  vec2 centered = v_uv - 0.5;
  float edgeRadial = 0.35 + length(centered) * 1.45;
  float rippleWarp = 0.0;
  float rippleRing = 0.0;
  float aspect = res.x / res.y;

  for (int i = 0; i < 4; i++) {
    vec4 rip = u_ripples[i];
    if (rip.w > 0.01) {
      float d = length((v_uv - rip.xy) * vec2(aspect, 1.0));
      float front = rip.z * 0.65;
      float band = exp(-pow((d - front) * 26.0, 2.0)) * rip.w;
      rippleWarp += band * 2.4;
      rippleRing += band;
    }
  }

  float splitPx = (1.6 * u_misregistration * edgeRadial + rippleWarp * 3.0) * safeDpr;
  vec2 splitDir = normalize(centered + vec2(0.001, -0.0007));
  vec2 cOffset = (vec2(-0.85, 0.55) * 0.6 + splitDir * 0.4) * splitPx * texel;
  vec2 mOffset = (vec2(0.85, -0.55) * 0.6 - splitDir * 0.4) * splitPx * texel;

  vec3 baseSrc = texture(u_sourceTex, clamp(v_uv + boilJitter, 0.001, 0.999)).rgb;
  vec3 cSrc = texture(u_sourceTex, clamp(v_uv + cOffset + boilJitter, 0.001, 0.999)).rgb;
  vec3 mSrc = texture(u_sourceTex, clamp(v_uv + mOffset + boilJitter, 0.001, 0.999)).rgb;

  // Preserve cyan on shifted edges and hot magenta on opposite print edges
  vec3 splitColor = vec3(
    mix(baseSrc.r, mSrc.r, 0.72),
    baseSrc.g,
    mix(baseSrc.b, cSrc.b, 0.76)
  );
  // Subtle chromatic edge pop without tinting neutral shadows
  vec3 splitDelta = abs(cSrc - mSrc);
  float edgeFringe = clamp(luma(splitDelta) * 2.2 * u_misregistration, 0.0, 1.0);

  vec3 rel = max(vec3(0.0), splitColor - u_bg * 0.85);
  float lum = luma(rel);
  float baseLum = luma(max(vec3(0.0), baseSrc - u_bg * 0.85));

  // Pointer aperture focus boost
  float pointerMask = 0.0;
  if (u_pointer.z > 0.5) {
    float pDist = length((v_uv - u_pointer.xy) * vec2(aspect, 1.0));
    pointerMask = 1.0 - smoothstep(0.11, 0.19, pDist);
  }

  // 1. Stepped cel-shaded comic fill
  vec3 cel = posterizeComic(rel, u_colorBands);
  vec3 color = u_bg * 0.85 + cel;

  // Inject electric cyan/magenta offset misregistration accents along fringes & ripples
  vec3 magentaPop = vec3(1.0, 0.16, 0.54);
  vec3 cyanPop = max(u_cyan, vec3(0.12, 0.92, 1.0));
  color += cyanPop * clamp(cSrc.b - baseSrc.b, 0.0, 1.0) * edgeFringe * 0.55;
  color += magentaPop * clamp(mSrc.r - baseSrc.r, 0.0, 1.0) * edgeFringe * 0.55;

  // 2. Rotated Ben-Day Halftone Dot Matrix (primary 45° + highlight 15° plate)
  float dotAmt = clamp(u_halftoneStrength + pointerMask * 0.28, 0.0, 1.8);
  if (dotAmt > 0.01) {
    float cellPx = max(3.0, (9.0 * safeDpr) / max(0.35, u_halftoneScale));
    vec2 p1 = rot2(0.785398) * (gl_FragCoord.xy / cellPx);
    vec2 f1 = fract(p1) - 0.5;
    float d1 = length(f1);
    float aa1 = 1.25 / cellPx;

    // Halftone dots bloom in midtones -> highlights and carve playful tonal texture
    float midGlow = smoothstep(0.12, 0.45, lum) * (1.0 - smoothstep(0.84, 1.02, lum));
    float dotRadius1 = clamp(mix(0.04, 0.43, smoothstep(0.10, 0.88, lum)), 0.0, 0.46);
    float dot1 = 1.0 - smoothstep(dotRadius1 - aa1, dotRadius1 + aa1, d1);

    // Secondary 15° highlight plate
    vec2 p2 = rot2(0.261799) * (gl_FragCoord.xy / (cellPx * 0.86));
    float d2 = length(fract(p2) - 0.5);
    float hiZone = smoothstep(0.54, 0.95, lum);
    float dot2 = 1.0 - smoothstep(0.27 - aa1, 0.27 + aa1, d2);

    vec3 dotTint = mix(cel * 1.32 + vec3(0.06), mix(cyanPop, magentaPop, hash21(floor(p1)) * 0.35), 0.22);
    color = mix(color, u_bg * 0.9 + dotTint, dot1 * midGlow * clamp(dotAmt * 0.62, 0.0, 0.9));
    color += u_core * dot2 * hiZone * clamp(dotAmt * 0.26, 0.0, 0.45);
  }

  // 3. Directional Hand-Inked Cross-Hatching in shadow bands (kept off deep black void)
  if (u_hatchStrength > 0.01) {
    float hatchPitch = max(3.5, 6.2 * safeDpr);
    vec2 wobble = vec2(sin(gl_FragCoord.y * 0.06 + boilTick * 1.3), cos(gl_FragCoord.x * 0.06 - boilTick * 1.1)) * 0.14;

    vec2 hUV1 = rot2(-0.6632) * (gl_FragCoord.xy / hatchPitch) + wobble;
    float lineDist1 = abs(fract(hUV1.x) - 0.5);
    float hMask1 = 1.0 - smoothstep(0.11, 0.24, lineDist1);

    vec2 hUV2 = rot2(0.9076) * (gl_FragCoord.xy / (hatchPitch * 1.08)) - wobble * 0.8;
    float lineDist2 = abs(fract(hUV2.x) - 0.5);
    float hMask2 = 1.0 - smoothstep(0.10, 0.22, lineDist2);

    // Shadow zone fades smoothly to zero inside deep background void (lum < 0.032)
    float activeInkBody = smoothstep(0.025, 0.085, lum);
    float shadowBand = activeInkBody * (1.0 - smoothstep(0.16, 0.44, lum));
    float deepShadow = activeInkBody * (1.0 - smoothstep(0.06, 0.22, lum));

    float hatchCut = clamp((hMask1 * shadowBand + hMask2 * deepShadow * 0.8) * u_hatchStrength * 0.72, 0.0, 0.92);
    color = mix(color, u_bg * 0.45, hatchCut);
  }

  // 4. Crisp Multi-Scale Sobel Ink Outlines (luma + chroma discontinuity)
  if (u_inkStrength > 0.01) {
    float stepPx = clamp(1.35 * safeDpr, 1.0, 2.8);
    vec2 ox = vec2(stepPx, 0.0) * texel;
    vec2 oy = vec2(0.0, stepPx) * texel;

    vec3 tl = texture(u_sourceTex, clamp(v_uv - ox + oy + boilJitter, 0.001, 0.999)).rgb;
    vec3 t  = texture(u_sourceTex, clamp(v_uv + oy + boilJitter, 0.001, 0.999)).rgb;
    vec3 tr = texture(u_sourceTex, clamp(v_uv + ox + oy + boilJitter, 0.001, 0.999)).rgb;
    vec3 l  = texture(u_sourceTex, clamp(v_uv - ox + boilJitter, 0.001, 0.999)).rgb;
    vec3 r  = texture(u_sourceTex, clamp(v_uv + ox + boilJitter, 0.001, 0.999)).rgb;
    vec3 bl = texture(u_sourceTex, clamp(v_uv - ox - oy + boilJitter, 0.001, 0.999)).rgb;
    vec3 b  = texture(u_sourceTex, clamp(v_uv - oy + boilJitter, 0.001, 0.999)).rgb;
    vec3 br = texture(u_sourceTex, clamp(v_uv + ox - oy + boilJitter, 0.001, 0.999)).rgb;

    vec3 gx = -tl - 2.0 * l - bl + tr + 2.0 * r + br;
    vec3 gy = -bl - 2.0 * b - br + tl + 2.0 * t + tr;
    float edgeCol = sqrt(dot(gx, gx) + dot(gy, gy));
    float lGx = -luma(tl) - 2.0 * luma(l) - luma(bl) + luma(tr) + 2.0 * luma(r) + luma(br);
    float lGy = -luma(bl) - 2.0 * luma(b) - luma(br) + luma(tl) + 2.0 * luma(t) + luma(tr);
    float edgeMag = max(length(vec2(lGx, lGy)), edgeCol * 0.72);

    float inkMask = smoothstep(0.18, 0.52, edgeMag) * clamp(u_inkStrength, 0.0, 1.5);
    // Bright-subject inner ink vs dark-subject outer comic rim line
    vec3 darkInk = mix(vec3(0.01, 0.015, 0.03), u_bg * 0.5, 0.6);
    float rimPop = smoothstep(0.32, 0.72, edgeMag) * smoothstep(0.05, 0.35, baseLum) * (1.0 - smoothstep(0.45, 0.85, baseLum));
    color = mix(color, darkInk, clamp(inkMask * 0.88, 0.0, 0.94));
    color += mix(cyanPop, magentaPop, 0.45) * rimPop * clamp(u_inkStrength * 0.28, 0.0, 0.42);
  }

  // 5. Pointer Spider-Sense Halftone Ring & Click Shockwaves
  if (rippleRing > 0.02) {
    float waveDots = 1.0 - smoothstep(0.18, 0.34, length(fract(gl_FragCoord.xy / (5.5 * safeDpr)) - 0.5));
    color += mix(cyanPop, magentaPop, waveDots) * clamp(rippleRing * 0.55, 0.0, 0.75);
  }
  if (pointerMask > 0.02) {
    float pDist = length((v_uv - u_pointer.xy) * vec2(aspect, 1.0));
    float ringLine = exp(-pow((pDist - 0.145) * 180.0, 2.0)) * 0.35;
    color += mix(cyanPop, magentaPop, 0.5) * ringLine;
  }

  // 6. Tactile Comic Paper Stock Grain
  if (u_paperGrain > 0.005) {
    float n = hash21(floor(gl_FragCoord.xy / max(1.0, safeDpr)) + vec2(boilTick * 0.37, boilTick * 0.71));
    float fiber = (n - 0.5) * u_paperGrain * 0.14 * smoothstep(0.02, 0.18, lum + 0.05);
    color += vec3(fiber * 1.04, fiber, fiber * 0.92);
  }

  fragColor = vec4(clamp(color, 0.0, 1.5), 1.0);
}
