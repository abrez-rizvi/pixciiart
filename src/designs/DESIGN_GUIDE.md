# Authoring Custom Designs in `pixciirt`

Drop a single `.ts` file inside `src/designs/<your-design>.ts` with a default-exported `DesignDefinition`. Vite auto-discovers it (`src/designs/registry.ts`) with instant HMR and adds it to the **Design** picker in Controls.

## 1. The Alpha-Routing Contract (`Amalgamation` View)

The compositor routes pixels across the 3 strata using **source alpha** (`fragColor.a` = `energy` in `0..1`), controlled by `spec.routing`:

- `0.00` (void): stays dark background (`palette.background`)
- `asciiMin` (`0.05`) -> `pixelMin` (`0.24`): **Dense ASCII** (`@WMB8SX=-:.` glyphs & edge contours)
- `pixelMin` (`0.24`) -> `crtMin` (`0.56`): **Macro Pixel** quantized blocks & Bayer dither
- `crtMin` (`0.56`) -> `1.00`: **Crisp CRT** neon lines, blooms, scanlines

For crisp results:
- Keep negative space at `alpha = 0.0` (so ASCII glyphs only emerge around actual glow/falloff instead of flooding empty space).
- Put soft halos in `0.08..0.48` alpha so they break into ASCII fringes and dithered pixel blocks.
- Put bright cores/strokes in `0.62..1.00` alpha so they pass cleanly to the crisp CRT + bloom layer.

## 2. GLSL Shader Contract (`kind: 'glsl'`)

Required boilerplate:
```glsl
#version 300 es
precision highp float;

in vec2 v_uv;
out vec4 fragColor;
```

Auto-bound uniforms (declare only what you use):
- `uniform float u_time;` — elapsed simulation time in seconds
- `uniform vec2 u_resolution;` — backing pixel dimensions `(width, height)`
- `uniform vec4 u_pointer;` — `(u, v, active, down)` in `[0..1]` UV space
- `uniform vec2 u_pointerVel;` — pointer UV velocity
- `uniform vec4 u_ripples[4];` — recent click ripples `(u, v, ageSec, strength)`
- Palette (`vec3` 0..1): `u_bg`, `u_cyan`, `u_mint`, `u_cobalt`, `u_violet`, `u_core`, `u_asciiLow`, `u_asciiHigh`
- Custom `params`: any slider in `design.params` binds automatically as `uniform float <param.key>;`

## 3. Canvas2D Contract (`kind: 'canvas'`)

When drawing typography, vector logos, posters, or charts with `renderCanvas({ ctx, width, height, time, dt, pointer, params, palette })`:
- `textureSource.frag.glsl` computes `energy = clamp(max(luma, maxChannel * 0.9) * alpha, 0.0, 1.0)`.
- Fill empty space with transparent (`ctx.clearRect(0, 0, width, height)`) or dark `#000`/`palette.background` strokes; bright high-contrast fills become CRT/pixel cores while softer glows/gradients become ASCII fringes.

## 4. URL Preview Parameters

Preview any design deterministically straight from the URL:
`/?design=<id>&view=amalgamation|ascii|pixel|crt&t=2.5&play=0&w=1080&h=1080&hud=0&controls=1&p.u_ringRadius=0.35`

- `t=<sec>` pauses on that exact simulation time unless `play=1` is also set.
- `w` & `h` resize the asset frame into canvas mode (`160..2400`).
- `hud=0` hides the corner `PIXCIIRT` pinned telemetry overlay.
- `p.<key>=<num>` overrides any custom parameter defined in `design.params`.

## 5. Minimal Templates

### GLSL Template
```ts
import type { DesignDefinition } from './types';

const FRAG = `#version 300 es
precision highp float;
in vec2 v_uv;
out vec4 fragColor;
uniform float u_time;
uniform vec2 u_resolution;
uniform vec3 u_bg, u_cyan, u_core;
uniform float u_scale;

void main() {
  float aspect = u_resolution.x / max(1.0, u_resolution.y);
  vec2 p = vec2((v_uv.x - 0.5) * aspect, v_uv.y - 0.5) * u_scale;
  float e = exp(-abs(length(p) - 0.35) * 18.0);
  vec3 col = u_bg + u_cyan * e + u_core * pow(e, 3.0);
  fragColor = vec4(col, clamp(e, 0.0, 1.0));
}
`;

export default {
  id: 'my-glsl-design',
  name: 'My GLSL Design',
  description: 'Short description.',
  kind: 'glsl',
  spec: { source: { type: 'glsl', fragmentShader: FRAG } },
  params: [{ key: 'u_scale', label: 'Scale', min: 0.5, max: 3, step: 0.05, defaultValue: 1 }],
} satisfies DesignDefinition;
```

### Canvas2D Template
```ts
import type { DesignDefinition } from './types';

export default {
  id: 'my-canvas-design',
  name: 'My Canvas Design',
  description: 'Short description.',
  kind: 'canvas',
  defaultSize: { width: 1080, height: 1080 },
  spec: {},
  renderCanvas({ ctx, width, height, time, palette }) {
    ctx.clearRect(0, 0, width, height);
    ctx.strokeStyle = palette.cyan;
    ctx.lineWidth = Math.max(2, width * 0.008);
    ctx.beginPath();
    ctx.arc(width * 0.5, height * 0.5, Math.min(width, height) * (0.28 + 0.03 * Math.sin(time * 2)), 0, Math.PI * 2);
    ctx.stroke();
  },
} satisfies DesignDefinition;
```
