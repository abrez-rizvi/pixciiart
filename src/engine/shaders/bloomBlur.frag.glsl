#version 300 es
precision highp float;

in vec2 v_uv;
out vec4 fragColor;

uniform sampler2D u_inputTex;
uniform vec2 u_texelSize;
uniform vec2 u_direction;

void main() {
  vec2 stepUv = u_direction * u_texelSize;
  vec3 result = texture(u_inputTex, v_uv).rgb * 0.227027;
  result += texture(u_inputTex, clamp(v_uv + stepUv * 1.384615, 0.001, 0.999)).rgb * 0.316216;
  result += texture(u_inputTex, clamp(v_uv - stepUv * 1.384615, 0.001, 0.999)).rgb * 0.316216;
  result += texture(u_inputTex, clamp(v_uv + stepUv * 3.230769, 0.001, 0.999)).rgb * 0.070270;
  result += texture(u_inputTex, clamp(v_uv - stepUv * 3.230769, 0.001, 0.999)).rgb * 0.070270;
  fragColor = vec4(result, 1.0);
}
