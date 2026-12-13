import type { CanvasRenderContext, DesignDefinition } from './types';

function renderBrutalistPoster({ ctx, width, height, time, pointer, params, palette }: CanvasRenderContext): void {
  const tickerSpeed = params.tickerSpeed ?? 1.0;
  const gridDensity = Math.max(4, Math.round(params.gridDensity ?? 8));
  const glowSpread = params.glowSpread ?? 0.85;

  ctx.clearRect(0, 0, width, height);
  ctx.save();

  const minDim = Math.min(width, height);
  const pad = minDim * 0.055;
  const innerW = width - pad * 2;
  const innerH = height - pad * 2;
  const unit = minDim / 1080;

  // Ambient crimson structural halo behind hero display type (drives ASCII + Bayer Pixel fringes)
  const halo = ctx.createRadialGradient(
    width * 0.44,
    height * 0.52,
    minDim * 0.05,
    width * 0.48,
    height * 0.52,
    minDim * (0.36 + 0.14 * glowSpread)
  );
  halo.addColorStop(0, `rgba(255, 43, 74, ${(0.42 * glowSpread).toFixed(3)})`);
  halo.addColorStop(0.55, `rgba(122, 22, 44, ${(0.28 * glowSpread).toFixed(3)})`);
  halo.addColorStop(1, 'rgba(122, 22, 44, 0)');
  ctx.fillStyle = halo;
  ctx.fillRect(pad, pad, innerW, innerH);

  // Swiss structural grid lines
  ctx.strokeStyle = 'rgba(255, 72, 102, 0.28)';
  ctx.lineWidth = Math.max(1, 1.6 * unit);
  for (let i = 1; i < gridDensity; i++) {
    const gx = pad + (innerW * i) / gridDensity;
    const gy = pad + (innerH * i) / gridDensity;
    ctx.beginPath();
    ctx.moveTo(gx, pad);
    ctx.lineTo(gx, pad + innerH);
    ctx.moveTo(pad, gy);
    ctx.lineTo(pad + innerW, gy);
    ctx.stroke();
  }

  // Outer poster frame border & corner registration marks
  ctx.strokeStyle = palette.cyan;
  ctx.lineWidth = Math.max(1.5, 3 * unit);
  ctx.strokeRect(pad, pad, innerW, innerH);

  const cross = 16 * unit;
  const corners: Array<[number, number]> = [
    [pad, pad],
    [pad + innerW, pad],
    [pad, pad + innerH],
    [pad + innerW, pad + innerH],
  ];
  ctx.strokeStyle = palette.core;
  ctx.lineWidth = Math.max(1.2, 2 * unit);
  for (const [cx, cy] of corners) {
    ctx.beginPath();
    ctx.moveTo(cx - cross, cy);
    ctx.lineTo(cx + cross, cy);
    ctx.moveTo(cx, cy - cross);
    ctx.lineTo(cx, cy + cross);
    ctx.stroke();
  }

  // Top & bottom clipped marquee ticker bands
  const bandH = 44 * unit;
  const drawTickerBand = (yTop: number, dir: number, text: string) => {
    ctx.save();
    ctx.fillStyle = 'rgba(255, 43, 74, 0.28)';
    ctx.fillRect(pad, yTop, innerW, bandH);
    ctx.strokeStyle = palette.cyan;
    ctx.lineWidth = Math.max(1, 2 * unit);
    ctx.strokeRect(pad, yTop, innerW, bandH);

    ctx.beginPath();
    ctx.rect(pad + 4 * unit, yTop, innerW - 8 * unit, bandH);
    ctx.clip();

    ctx.font = `700 ${Math.round(20 * unit)}px "JetBrains Mono", Consolas, monospace`;
    ctx.fillStyle = palette.core;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const chunkW = ctx.measureText(text).width + 36 * unit;
    const shift = ((time * tickerSpeed * 95 * dir) % chunkW + chunkW) % chunkW;
    for (let x = pad - chunkW + shift; x < pad + innerW + chunkW; x += chunkW) {
      ctx.fillText(text, x, yTop + bandH * 0.52);
    }
    ctx.restore();
  };

  drawTickerBand(pad, 1, 'SIGNAL // PIXEL // PHOSPHOR // ASCII // CRT //');
  drawTickerBand(pad + innerH - bandH, -1, 'PIXCIIRT // AMALGAMATION // 1080X1080 // VER.01 //');

  // Wireframe latitude/longitude sphere emblem in upper-right cell
  const sphereR = Math.min(innerW, innerH) * 0.115;
  const sx = pad + innerW - sphereR - 36 * unit;
  const sy = pad + bandH + sphereR + 36 * unit;
  ctx.strokeStyle = palette.mint;
  ctx.lineWidth = Math.max(1.2, 2.2 * unit);
  ctx.beginPath();
  ctx.arc(sx, sy, sphereR, 0, Math.PI * 2);
  ctx.stroke();
  for (let i = -2; i <= 2; i++) {
    const lat = (i / 3) * sphereR;
    const rx = Math.sqrt(Math.max(0, sphereR * sphereR - lat * lat));
    ctx.beginPath();
    ctx.ellipse(sx, sy + lat, rx, Math.max(2, rx * 0.24), 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  for (let j = 0; j < 3; j++) {
    const rot = time * 0.65 + (j * Math.PI) / 3;
    const rx = Math.max(3 * unit, Math.abs(Math.cos(rot)) * sphereR);
    ctx.beginPath();
    ctx.ellipse(sx, sy, rx, sphereR, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Metadata stamps upper-left
  ctx.font = `700 ${Math.round(23 * unit)}px "JetBrains Mono", Consolas, monospace`;
  ctx.fillStyle = palette.mint;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillText('SYS // 04 — RASTER KINETICS', pad + 26 * unit, pad + bandH + 26 * unit);
  ctx.fillStyle = '#ffe0da';
  ctx.font = `600 ${Math.round(18 * unit)}px "JetBrains Mono", Consolas, monospace`;
  ctx.fillText(`T=${time.toFixed(2)}S  GRID=${gridDensity}X${gridDensity}`, pad + 26 * unit, pad + bandH + 60 * unit);

  // Hero stacked brutalist display type with crimson glow halo underneath stark ivory fill
  const words = ['SIGNAL', 'NOISE', 'FORM'];
  const fontPx = Math.round(156 * unit);
  const lineH = fontPx * 1.04;
  const blockTop = height * 0.51 - (words.length * lineH) * 0.46;
  const textX = pad + 26 * unit;

  ctx.font = `900 ${fontPx}px Impact, "Arial Black", system-ui, sans-serif`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';

  for (let i = 0; i < words.length; i++) {
    const y = blockTop + i * lineH;
    const pulseX = i === 1 ? Math.sin(time * 1.4) * 14 * unit : 0;

    // Crimson shadow & outline layer (quantizes into Pixel/ASCII edge fringe)
    ctx.save();
    ctx.shadowColor = palette.cyan;
    ctx.shadowBlur = 38 * glowSpread * unit;
    ctx.fillStyle = i === 1 ? palette.cyan : palette.mint;
    ctx.fillText(words[i], textX + pulseX + 6 * unit, y + 6 * unit);
    ctx.restore();

    // Stark ivory hero foreground
    ctx.fillStyle = i === 1 ? '#ffe6eb' : palette.core;
    ctx.fillText(words[i], textX + pulseX, y);
  }

  // Kinetic frequency barcode bars along right margin
  const barX = pad + innerW - 150 * unit;
  const barBaseY = pad + innerH - bandH - 36 * unit;
  const barCount = 16;
  const barW = 6 * unit;
  for (let i = 0; i < barCount; i++) {
    const phase = time * (2.6 * tickerSpeed + 0.5) + i * 0.55;
    const amp = 0.2 + 0.8 * (0.5 + 0.5 * Math.sin(phase) * Math.cos(i * 1.7 - time));
    const bh = amp * 130 * unit;
    ctx.fillStyle = amp > 0.72 ? palette.core : palette.cyan;
    ctx.fillRect(barX + i * 8.5 * unit, barBaseY - bh, barW, bh);
  }

  // Pointer-reactive coordinate crosshair pill inside poster
  if (pointer[2] > 0.5) {
    const px = pointer[0] * width;
    const py = (1 - pointer[1]) * height;
    ctx.strokeStyle = palette.core;
    ctx.lineWidth = 1.6 * unit;
    ctx.beginPath();
    ctx.moveTo(px - 22 * unit, py);
    ctx.lineTo(px + 22 * unit, py);
    ctx.moveTo(px, py - 22 * unit);
    ctx.lineTo(px, py + 22 * unit);
    ctx.stroke();
  }

  ctx.restore();
}

const brutalistPosterDesign: DesignDefinition = {
  id: 'brutalist-poster',
  name: 'Brutalist Poster',
  description: 'Kinetic 1080×1080 Swiss poster blending display type with halftone & CRT optics.',
  kind: 'canvas',
  order: 5,
  defaultView: 'amalgamation',
  defaultSize: { width: 1080, height: 1080 },
  spec: {
    palette: {
      background: '#080305',
      cyan: '#ff2b4a',
      mint: '#ff7a59',
      cobalt: '#7a162c',
      violet: '#ff4d88',
      core: '#fff5f2',
      asciiLow: '#47121d',
      asciiHigh: '#ff8da1',
    },
    pixel: {
      pixelSize: 6,
      ditherStrength: 0.96,
    },
    ascii: {
      cellHeight: 10,
      colorMix: 0.92,
      edgeThreshold: 0.28,
    },
    crt: {
      bloomStrength: 0.54,
      scanlines: 0.36,
      curvature: 0.032,
      chromaticAberration: 0.42,
    },
  },
  params: [
    { key: 'tickerSpeed', label: 'Scroll Speed', min: 0.0, max: 2.5, step: 0.05, defaultValue: 1.0 },
    {
      key: 'gridDensity',
      label: 'Grid Density',
      min: 4,
      max: 16,
      step: 1,
      defaultValue: 8,
      format: (v) => String(Math.round(v)),
    },
    { key: 'glowSpread', label: 'Glow Halo', min: 0.2, max: 1.5, step: 0.05, defaultValue: 0.85 },
  ],
  renderCanvas: renderBrutalistPoster,
};

export default brutalistPosterDesign;
