import { describe, expect, it } from 'vitest';
import { ShaderCompileError, parseShaderInfoLog } from '../src/engine/types';

describe('GLSL shader error diagnostics', () => {
  it('parses WebGL/ANGLE ERROR line numbers and extracts source lines', () => {
    const src = [
      '#version 300 es',
      'precision highp float;',
      'out vec4 fragColor;',
      'void main() {',
      '  fragColor = badSymbol;',
      '}',
    ].join('\n');

    const log = "ERROR: 0:5: 'badSymbol' : undeclared identifier\nERROR: 0:5: 'assign' : cannot convert";
    const diagnostics = parseShaderInfoLog(log, src);
    expect(diagnostics).toHaveLength(2);
    expect(diagnostics[0]).toEqual({
      line: 5,
      message: "'badSymbol' : undeclared identifier",
      sourceLine: '  fragColor = badSymbol;',
    });

    const err = new ShaderCompileError({
      stage: 'fragment',
      shaderName: 'customSource.frag',
      rawLog: log,
      diagnostics,
    });
    expect(err.message).toContain('customSource.frag');
    expect(err.message).toContain('line 5');
    expect(err.diagnostics[0].line).toBe(5);
  });
});
