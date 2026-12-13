#version 300 es
precision highp float;

in vec2 v_uv;
out vec4 fragColor;

uniform sampler2D u_inputTex;
uniform float u_threshold;

void main() {
  vec3 c = texture(u_inputTex, v_uv).rgb;
  float brightness = max(c.r, max(c.g, c.b));
  float knee = 0.25;
  float soft = brightness - u_threshold + knee;
  soft = clamp(soft, 0.0, 2.0 * knee);
  soft = (soft * soft) / (4.0 * knee + 0.0001);
  float contrib = max(soft, brightness - u_threshold) / max(brightness, 0.0001);
  fragColor = vec4(c * max(0.0, contrib), 1.0);
}
