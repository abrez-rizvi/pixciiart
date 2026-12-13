#version 300 es
precision highp float;

in vec2 v_uv;
out vec4 fragColor;

uniform float u_time;
uniform vec2 u_resolution;
uniform vec4 u_pointer;      // xy = uv, z = active (0/1), w = down (0/1)
uniform vec2 u_pointerVel;
uniform vec4 u_ripples[4];   // xy = uv, z = age (sec), w = strength

uniform float u_speed;
uniform float u_turbulence;
uniform int u_ribbonCount;
uniform float u_sparkDensity;
uniform float u_pointerStrength;

uniform vec3 u_bg;
uniform vec3 u_cyan;
uniform vec3 u_mint;
uniform vec3 u_cobalt;
uniform vec3 u_violet;
uniform vec3 u_core;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float noise2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
  for (int i = 0; i < 4; i++) {
    v += a * noise2(p);
    p = rot * p * 2.05;
    a *= 0.5;
  }
  return v;
}

// Rotated coordinate system along diagonal top-left -> bottom-right stream
vec2 toStreamFrame(vec2 uv, float aspect) {
  vec2 p = vec2((uv.x - 0.5) * aspect, uv.y - 0.48);
  float ang = -0.44;
  float c = cos(ang);
  float s = sin(ang);
  return vec2(p.x * c + p.y * s, -p.x * s + p.y * c);
}

float spineY(float s, float t, float turb) {
  float wave1 = 0.145 * sin(s * 3.1 - t * 0.58);
  float wave2 = 0.075 * sin(s * 6.2 - t * 0.88 + 1.15);
  float wave3 = 0.032 * cos(s * 10.4 - t * 1.18 - 0.4) * turb;
  return wave1 + wave2 + wave3;
}

void main() {
  float aspect = u_resolution.x / max(1.0, u_resolution.y);
  float t = u_time * u_speed;

  // Pointer displacement & shockwave ripples
  vec2 uv = v_uv;
  float ptrBoost = 0.0;
  if (u_pointer.z > 0.5 && u_pointerStrength > 0.001) {
    vec2 diff = uv - u_pointer.xy;
    diff.x *= aspect;
    float d = length(diff);
    float infl = exp(-d * d * 24.0) * u_pointerStrength;
    vec2 dir = d > 0.0005 ? diff / d : vec2(0.0);
    uv -= dir * infl * (0.045 + 0.035 * u_pointer.w) / vec2(aspect, 1.0);
    uv -= u_pointerVel * infl * 0.08;
    ptrBoost += infl * (0.45 + 0.45 * u_pointer.w);
  }

  for (int i = 0; i < 4; i++) {
    vec4 rip = u_ripples[i];
    if (rip.w > 0.001) {
      vec2 rd = uv - rip.xy;
      rd.x *= aspect;
      float dist = length(rd);
      float radius = rip.z * 0.55;
      float ring = exp(-pow((dist - radius) * 14.0, 2.0)) * rip.w;
      vec2 rdir = dist > 0.0005 ? rd / dist : vec2(0.0);
      uv -= rdir * ring * 0.032 / vec2(aspect, 1.0);
      ptrBoost += ring * 0.65;
    }
  }

  vec2 st = toStreamFrame(uv, aspect);
  float s = st.x;
  float n = st.y;

  float baseSpine = spineY(s, t, u_turbulence);
  float warpNoise = (fbm(vec2(s * 2.1 - t * 0.36, n * 3.0 + t * 0.12)) - 0.5) * 0.14 * u_turbulence;
  float distFromSpine = n - (baseSpine + warpNoise * 0.35);

  vec3 accum = vec3(0.0);
  float peakEnergy = 0.0;

  // Braided ribbon strands
  int count = clamp(u_ribbonCount, 1, 12);
  for (int i = 0; i < 12; i++) {
    if (i >= count) break;
    float fi = float(i);
    float normI = fi / max(1.0, float(count - 1));
    float centered = (normI - 0.5) * 2.0;

    float freq = 3.8 + mod(fi * 1.37, 3.0);
    float phase = fi * 1.18 + t * (0.62 + 0.08 * mod(fi, 3.0));
    float braid = 0.078 * sin(s * freq - phase) + 0.042 * centered * cos(s * 2.3 - t * 0.42 + fi);
    float offset = centered * (0.145 + 0.04 * u_turbulence) + braid + warpNoise * (0.28 + 0.35 * abs(centered));

    float d = abs(distFromSpine - offset);

    // Travelling bright energy surges along each strand
    float surgePhase = s * 1.55 - t * (0.72 + 0.12 * sin(fi * 2.1)) + fi * 0.9;
    float surge = 0.55 + 0.65 * pow(0.5 + 0.5 * sin(surgePhase), 3.0);
    surge += 0.35 * pow(0.5 + 0.5 * sin(s * 3.4 - t * 1.15 - fi * 1.7), 5.0);

    float width = mix(0.0085, 0.017, 0.5 + 0.5 * sin(fi * 2.7 + s * 2.0));
    float coreLine = exp(-pow(d / width, 2.0));
    float haloLine = exp(-pow(d / (width * 3.8), 2.0));

    // Strand palette variation: central cyan/mint, cobalt weave, outer violet/magenta
    vec3 strandColor;
    float hueSel = fract(fi * 0.382 + 0.12);
    if (abs(centered) > 0.72) {
      strandColor = mix(u_violet, u_cobalt, 0.35 + 0.35 * sin(s * 2.0 + fi));
    } else if (hueSel < 0.34) {
      strandColor = mix(u_cyan, u_mint, 0.45 + 0.35 * sin(s * 1.8 - t * 0.4));
    } else if (hueSel < 0.68) {
      strandColor = mix(u_cobalt, u_cyan, 0.65);
    } else {
      strandColor = mix(u_mint, u_violet, 0.25 + 0.25 * cos(s * 2.5 + fi));
    }

    float energy = (coreLine * 0.72 + haloLine * 0.16) * surge;
    accum += strandColor * energy;
    // White-hot core convergence without blowing out neighboring strands
    accum += u_core * pow(coreLine * clamp(surge * 0.78, 0.0, 1.2), 2.8) * 0.34;
    peakEnergy += coreLine * surge;
  }

  // Broad turbulent structural envelope + fine contour tendrils (drives ASCII & Pixel terraces)
  float envNoise = fbm(vec2(s * 2.6 - t * 0.28, (n - baseSpine) * 5.2 + 3.1));
  float ridgeNoise = 1.0 - abs(fbm(vec2(s * 4.4 - t * 0.42, (n - baseSpine) * 7.5)) * 2.0 - 1.0);
  float broadBand = exp(-pow(distFromSpine / (0.24 + 0.06 * envNoise), 2.0));
  float shelfTerrace = smoothstep(0.28, 0.88, envNoise * broadBand * 1.45);
  float tendrils = pow(max(0.0, ridgeNoise), 3.4) * exp(-pow(distFromSpine / 0.36, 2.0)) * 0.54 * u_turbulence;

  vec3 bodyColor = mix(u_cobalt * 0.38, mix(u_cyan, u_mint, envNoise), 0.56);
  accum += bodyColor * (broadBand * 0.11 + tendrils * 0.22);

  // Tangential glowing ember streaks drifting off the ribbons
  float emberAccum = 0.0;
  vec3 emberColor = vec3(0.0);
  if (u_sparkDensity > 0.001) {
    vec2 cellGrid = vec2(s * 14.0 - t * 1.9, (n - baseSpine) * 18.0);
    vec2 gid = floor(cellGrid);
    vec2 gf = fract(cellGrid) - 0.5;
    float rnd = hash21(gid);
    if (rnd > mix(0.96, 0.78, clamp(u_sparkDensity * 0.5, 0.0, 1.0))) {
      float life = fract(t * 0.65 + rnd * 13.7);
      float lifeEnv = sin(life * 3.14159265);
      vec2 jitter = vec2(hash21(gid + 3.1) - 0.5, hash21(gid + 7.9) - 0.5) * 0.45;
      vec2 dvec = gf - jitter;
      // Elongated tangential streak
      float streak = exp(-(dvec.x * dvec.x * 16.0 + dvec.y * dvec.y * 140.0));
      float nearRibbon = exp(-pow(distFromSpine / 0.38, 2.0));
      float e = streak * lifeEnv * nearRibbon * u_sparkDensity * 1.25;
      emberAccum += e;
      emberColor += mix(u_mint, mix(u_cyan, u_violet, fract(rnd * 7.3)), fract(rnd * 11.1)) * e;
    }
  }

  accum += emberColor + u_core * emberAccum * 0.35;
  accum += mix(u_cyan, u_core, 0.5) * ptrBoost * 0.48;

  // Combine background + ribbons
  vec3 finalRgb = u_bg + accum;

  // Structural envelope in alpha for ASCII / Pixel strata routing
  float lum = dot(accum, vec3(0.24, 0.64, 0.12));
  float envelope = clamp(max(lum, max(shelfTerrace * 0.68, tendrils * 0.85)) + ptrBoost * 0.35, 0.0, 1.0);

  fragColor = vec4(finalRgb, envelope);
}
