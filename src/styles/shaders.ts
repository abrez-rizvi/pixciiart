import spiderverseFragSrc from './shaders/spiderverse.frag.glsl?raw';

const STYLE_FRAGMENT_SHADERS: Record<string, string> = {
  spiderverse: spiderverseFragSrc,
};

export function getStyleFragmentShader(styleId: string): string | undefined {
  return STYLE_FRAGMENT_SHADERS[styleId];
}
