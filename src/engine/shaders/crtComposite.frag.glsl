#version 300 es
precision highp float;

in vec2 v_uv;
out vec4 fragColor;

uniform sampler2D u_preCrtTex;
uniform sampler2D u_bloomTightTex;
uniform sampler2D u_bloomWideTex;

uniform vec2 u_resolution;
uniform float u_bloomStrength;
uniform float u_scanlines;
uniform float u_phosphorMask;
uniform float u_chromaticAberration;
uniform float u_curvature;
uniform float u_vignette;
uniform float u_bezel;
uniform float u_phosphorFloor;

vec2 warpBarrel(vec2 uv, float k) {
  if (k <= 0.0) return uv;
  vec2 p = uv * 2.0 - 1.0;
  p *= 1.0 + k * dot(p, p);
  return p * 0.5 + 0.5;
}

float roundedBoxSdf(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

void main() {
  vec2 uv = warpBarrel(v_uv, u_curvature);

  // Subtle curved CRT bezel boundary
  float screenMask = 1.0;
  float bezelGlow = 0.0;
  if (u_bezel > 0.001 || u_curvature > 0.001) {
    vec2 bp = uv * 2.0 - 1.0;
    float edgeDist = roundedBoxSdf(bp, vec2(0.992, 0.988), 0.045);
    screenMask = 1.0 - smoothstep(-0.008, 0.012, edgeDist);
    bezelGlow = exp(-abs(edgeDist) * 90.0) * 0.13 * u_bezel;
  }

  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) {
    vec3 outerCol = vec3(0.02, 0.032, 0.04) * bezelGlow;
    fragColor = vec4(outerCol, 1.0);
    return;
  }

  // Radial + horizontal RGB chromatic aberration
  vec2 centerOffset = uv - 0.5;
  float caScale = u_chromaticAberration * (0.0014 + 0.0028 * dot(centerOffset, centerOffset));
  vec2 caVec = normalize(centerOffset + vec2(0.0001)) * caScale + vec2(u_chromaticAberration * 0.0008, 0.0);

  vec3 sharp;
  if (u_chromaticAberration > 0.001) {
    sharp.r = texture(u_preCrtTex, clamp(uv + caVec, 0.0, 1.0)).r;
    sharp.g = texture(u_preCrtTex, uv).g;
    sharp.b = texture(u_preCrtTex, clamp(uv - caVec, 0.0, 1.0)).b;
  } else {
    sharp = texture(u_preCrtTex, uv).rgb;
  }

  vec3 col = sharp;
  if (u_bloomStrength > 0.001) {
    vec3 bloomTight = texture(u_bloomTightTex, uv).rgb;
    vec3 bloomWide = texture(u_bloomWideTex, uv).rgb;
    col += (bloomTight * 0.65 + bloomWide * 0.55) * u_bloomStrength;
  }

  // Faint illuminated CRT glass phosphor floor in dark void regions
  if (u_phosphorFloor > 0.001) {
    float vigBase = 1.0 - 0.45 * dot(centerOffset, centerOffset);
    col += vec3(0.04, 0.12, 0.15) * u_phosphorFloor * vigBase;
  }

  // Horizontal scanlines (bright highlights bloom gently across scanlines)
  if (u_scanlines > 0.001) {
    float scanFreq = max(180.0, min(420.0, u_resolution.y * 0.48));
    float scanWave = 0.5 + 0.5 * sin(uv.y * scanFreq * 6.2831853);
    float lum = dot(col, vec3(0.25, 0.65, 0.10));
    float scanDepth = u_scanlines * (0.48 - 0.28 * clamp(lum, 0.0, 1.0));
    col *= 1.0 - scanDepth * (1.0 - scanWave);
  }

  // Vertical RGB phosphor aperture grille texture
  if (u_phosphorMask > 0.001) {
    float px = gl_FragCoord.x;
    float tri = mod(px, 3.0);
    vec3 grille = vec3(
      tri < 1.0 ? 1.12 : 0.88,
      (tri >= 1.0 && tri < 2.0) ? 1.12 : 0.88,
      tri >= 2.0 ? 1.12 : 0.88
    );
    col *= mix(vec3(1.0), grille, u_phosphorMask);
  }

  // Corner & bezel vignette
  if (u_vignette > 0.001) {
    float r2 = dot(centerOffset, centerOffset);
    float vig = clamp(1.0 - r2 * (0.65 + 0.75 * u_vignette), 0.12, 1.0);
    col *= vig;
  }

  // Soft highlight rolloff (preserves luminous cyan/mint/violet saturation)
  col = col / (1.0 + col * 0.36);

  // Apply bezel mask & subtle glass edge rim
  vec3 bezelColor = vec3(0.025, 0.038, 0.046) * (0.4 + bezelGlow * 4.0);
  col = mix(bezelColor, col + vec3(0.08, 0.16, 0.18) * bezelGlow, screenMask);

  fragColor = vec4(col, 1.0);
}
