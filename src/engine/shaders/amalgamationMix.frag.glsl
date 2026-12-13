#version 300 es
precision highp float;

in vec2 v_uv;
out vec4 fragColor;

uniform sampler2D u_sourceTex;
uniform sampler2D u_pixelTex;
uniform sampler2D u_asciiTex;
uniform sampler2D u_fontAtlasTex;
uniform sampler2D u_pinnedCharTex;
uniform sampler2D u_pinnedColorTex;

uniform int u_view;       // 0=amalgamation, 1=ascii, 2=pixel, 3=crt
uniform vec2 u_resolution;
uniform float u_cols;
uniform float u_rows;

uniform float u_asciiMin;
uniform float u_pixelMin;
uniform float u_pixelMax;
uniform float u_crtMin;
uniform float u_asciiStrength;
uniform float u_pixelStrength;
uniform float u_crtStrength;

uniform int u_lensMode;   // 0=off, 1=crt, 2=pixel, 3=ascii
uniform float u_lensRadius;
uniform vec4 u_pointer;   // xy=uv, z=active, w=down

uniform vec3 u_bg;

float sampleGlyph(int charIdx, vec2 localUv) {
  int safeIdx = clamp(charIdx, 0, 94);
  int col = safeIdx % 16;
  int row = safeIdx / 16;
  vec2 safeLocal = clamp(localUv, vec2(0.03), vec2(0.97));
  vec2 atlasUv = (vec2(float(col), float(row)) + safeLocal) / vec2(16.0, 6.0);
  return texture(u_fontAtlasTex, atlasUv).a;
}

void main() {
  vec3 color;

  if (u_view == 1) {
    color = texture(u_asciiTex, v_uv).rgb;
  } else if (u_view == 2) {
    color = texture(u_pixelTex, v_uv).rgb;
  } else if (u_view == 3) {
    color = texture(u_sourceTex, v_uv).rgb;
  } else {
    vec4 src = texture(u_sourceTex, v_uv);
    vec4 pix = texture(u_pixelTex, v_uv);
    vec4 asc = texture(u_asciiTex, v_uv);

    // Amalgamation: route outer body -> ASCII, midtone flanks & sparks -> Pixel, hot cores -> CRT ribbons
    vec3 srcRel = max(vec3(0.0), src.rgb - u_bg);
    vec3 ascRel = max(vec3(0.0), asc.rgb - u_bg);
    vec3 pixRel = max(vec3(0.0), pix.rgb - u_bg);

    float lum = max(dot(srcRel, vec3(0.24, 0.64, 0.12)), src.a * 0.85);

    float asciiMask = smoothstep(u_asciiMin, u_asciiMin + 0.16, max(lum, asc.a));
    float pixelIn = smoothstep(u_pixelMin - 0.08, u_pixelMin + 0.12, lum);
    float pixelOut = 1.0 - smoothstep(u_pixelMax - 0.08, u_pixelMax + 0.18, lum);
    float pixelBand = pixelIn * pixelOut;
    float sparkOverlay = smoothstep(0.18, 0.72, pix.a) * (1.0 - smoothstep(0.45, 0.88, lum));
    float crtMask = smoothstep(u_crtMin, u_crtMin + 0.28, lum);

    vec3 composed = u_bg;
    // Base structural ASCII layer (fades gently under bright macro-pixel blocks)
    composed += ascRel * asciiMask * u_asciiStrength * (1.0 - pixelBand * 0.52);
    // Midtone dithered macro-pixel band + detached square sparks
    composed = mix(composed, u_bg + pixRel * u_pixelStrength, clamp(pixelBand * 0.88, 0.0, 1.0));
    composed += pixRel * sparkOverlay * u_pixelStrength * 0.85;
    // Peak smooth luminous CRT ribbon cores on top
    composed += srcRel * crtMask * u_crtStrength;

    // Interactive pointer lens aperture
    if (u_lensMode != 0 && u_pointer.z > 0.5) {
      float aspect = u_resolution.x / max(1.0, u_resolution.y);
      vec2 diff = (v_uv - u_pointer.xy) * vec2(aspect, 1.0);
      float dist = length(diff);
      float lensMask = 1.0 - smoothstep(u_lensRadius * 0.78, u_lensRadius, dist);
      if (lensMask > 0.001) {
        vec3 lensTarget = composed;
        if (u_lensMode == 1) lensTarget = src.rgb * 1.08;
        else if (u_lensMode == 2) lensTarget = pix.rgb * 1.05;
        else if (u_lensMode == 3) lensTarget = asc.rgb * 1.12;
        composed = mix(composed, lensTarget, lensMask);
      }
      // Subtle crisp aperture ring
      float ring = exp(-pow((dist - u_lensRadius * 0.92) * 190.0, 2.0)) * 0.24;
      composed += vec3(0.35, 0.95, 0.92) * ring;
    }

    color = composed;
  }

  // Pinned monospace cells (setCells) bypass luminance scrambling cleanly
  vec2 gridUv = vec2(v_uv.x, 1.0 - v_uv.y);
  vec2 gridSize = vec2(max(1.0, u_cols), max(1.0, u_rows));
  vec2 cell = floor(gridUv * gridSize);
  vec2 localUv = fract(gridUv * gridSize);
  vec2 cellTexUv = (cell + 0.5) / gridSize;

  vec4 pChar = texture(u_pinnedCharTex, cellTexUv);
  if (pChar.a > 0.5) {
    vec4 pCol = texture(u_pinnedColorTex, cellTexUv);
    int charIdx = int(floor(pChar.r * 255.0 + 0.5));
    float glyph = (charIdx == 0) ? 0.0 : sampleGlyph(charIdx, localUv);
    // Subtle dark backing pad so pinned HUD text stays legible over hot ribbons
    color = mix(color, u_bg * 0.55, 0.88 * pCol.a);
    color = mix(color, pCol.rgb * 1.12, glyph * pCol.a);
  }

  fragColor = vec4(color, 1.0);
}
