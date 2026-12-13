#version 300 es
precision highp float;

in vec2 v_uv;
out vec4 fragColor;

uniform sampler2D u_mediaTex;
uniform vec2 u_resolution;
uniform vec2 u_mediaResolution;
uniform float u_flipY;

void main() {
  float canvasAspect = u_resolution.x / max(1.0, u_resolution.y);
  float mediaAspect = max(1.0, u_mediaResolution.x) / max(1.0, u_mediaResolution.y);

  vec2 uv = v_uv;
  if (u_flipY > 0.5) {
    uv.y = 1.0 - uv.y;
  }

  // Cover-fit media cleanly into viewport
  vec2 centered = uv - 0.5;
  if (canvasAspect > mediaAspect) {
    centered.y *= mediaAspect / canvasAspect;
  } else {
    centered.x *= canvasAspect / mediaAspect;
  }
  vec2 sampleUv = clamp(centered + 0.5, 0.0, 1.0);

  vec4 tex = texture(u_mediaTex, sampleUv);
  float lum = dot(tex.rgb, vec3(0.2126, 0.7152, 0.0722));
  float env = clamp(max(lum, max(tex.r, max(tex.g, tex.b)) * 0.9) * tex.a, 0.0, 1.0);
  fragColor = vec4(tex.rgb * tex.a, env);
}
