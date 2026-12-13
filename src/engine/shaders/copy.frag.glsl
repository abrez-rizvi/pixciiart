#version 300 es
precision highp float;

in vec2 v_uv;
out vec4 fragColor;

uniform sampler2D u_inputTex;

void main() {
  fragColor = texture(u_inputTex, v_uv);
}
