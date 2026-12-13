import type { CanvasRenderContext, DesignDefinition } from './types';

function positiveMod(a: number, b: number): number {
  return ((a % b) + b) % b;
}

function renderSonarCanvas({ ctx, width, height, time, pointer, params, palette }: CanvasRenderContext): void {
  const sweepSpeed = params.sweepSpeed ?? 0.9;
  const targetCount = Math.round(params.targetCount ?? 10);
  const trailArc = params.trailArc ?? 0.62;

  ctx.clearRect(0, 0, width, height);
  ctx.save();

  const cx = width * 0.5;
  const cy = height * 0.5;
  const radius = Math.min(width, height) * 0.39;
  const unit = Math.max(1, radius / 260);
  const twoPi = Math.PI * 2;
  const sweepAngle = positiveMod(time * sweepSpeed * 1.4 - Math.PI * 0.5, twoPi);

  // Subtle ambient phosphor field inside dish (low alpha -> feeds outer ASCII/pixel)
  const dishGlow = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius);
  dishGlow.addColorStop(0, 'rgba(28, 255, 136, 0.18)');
  dishGlow.addColorStop(0.55, 'rgba(13, 122, 71, 0.11)');
  dishGlow.addColorStop(1, 'rgba(13, 122, 71, 0.02)');
  ctx.fillStyle = dishGlow;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, twoPi);
  ctx.fill();

  // Graduated sweep wedge (leading edge hits CRT, middle Bayer pixels, trailing edge ASCII)
  const slices = 22;
  const arcLen = trailArc * Math.PI * 0.95;
  for (let i = 0; i < slices; i++) {
    const f0 = i / slices;
    const f1 = (i + 1) / slices;
    const a0 = sweepAngle - arcLen * (1 - f0);
    const a1 = sweepAngle - arcLen * (1 - f1);
    const alpha = 0.03 + Math.pow(f1, 1.9) * 0.52;
    ctx.fillStyle = `rgba(28, 255, 136, ${alpha.toFixed(3)})`;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, radius * 0.992, a0, a1);
    ctx.closePath();
    ctx.fill();
  }

  // Concentric range rings
  ctx.strokeStyle = 'rgba(28, 255, 136, 0.42)';
  for (let i = 1; i <= 4; i++) {
    const r = radius * (i * 0.25);
    ctx.lineWidth = i === 4 ? 2.1 * unit : 1.25 * unit;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, twoPi);
    ctx.stroke();
  }

  // Cardinal crosshairs & diagonal reference ticks
  ctx.strokeStyle = 'rgba(56, 232, 158, 0.28)';
  ctx.lineWidth = 1.1 * unit;
  ctx.beginPath();
  ctx.moveTo(cx - radius, cy);
  ctx.lineTo(cx + radius, cy);
  ctx.moveTo(cx, cy - radius);
  ctx.lineTo(cx, cy + radius);
  ctx.stroke();

  // Outer degree compass ticks
  for (let deg = 0; deg < 360; deg += 10) {
    const rad = (deg * Math.PI) / 180 - Math.PI * 0.5;
    const major = deg % 30 === 0;
    const r0 = radius * (major ? 0.925 : 0.96);
    const r1 = radius * 1.0;
    ctx.strokeStyle = major ? 'rgba(136, 255, 190, 0.72)' : 'rgba(28, 255, 136, 0.36)';
    ctx.lineWidth = (major ? 2.0 : 1.1) * unit;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(rad) * r0, cy + Math.sin(rad) * r0);
    ctx.lineTo(cx + Math.cos(rad) * r1, cy + Math.sin(rad) * r1);
    ctx.stroke();
  }

  // Crisp cardinal bearing callouts
  const fontSize = Math.max(11, Math.round(14.5 * unit));
  ctx.font = `700 ${fontSize}px "JetBrains Mono", Consolas, monospace`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = palette.mint;
  const labelDist = radius * 1.08;
  const bearings: Array<[number, string]> = [
    [-Math.PI * 0.5, '000'],
    [0, '090'],
    [Math.PI * 0.5, '180'],
    [Math.PI, '270'],
  ];
  for (const [ang, text] of bearings) {
    ctx.fillText(text, cx + Math.cos(ang) * labelDist, cy + Math.sin(ang) * labelDist);
  }

  // Drifting sonar targets illuminated dynamically by passing sweep ray
  for (let i = 0; i < targetCount; i++) {
    const seed = i + 1;
    const baseAngle = positiveMod(seed * 2.39996 + time * (0.045 + (i % 3) * 0.018), twoPi);
    const distFrac = 0.24 + ((seed * 0.37) % 0.66) + 0.04 * Math.sin(time * 0.7 + seed);
    const r = radius * Math.min(0.91, Math.max(0.16, distFrac));
    const tx = cx + Math.cos(baseAngle) * r;
    const ty = cy + Math.sin(baseAngle) * r;

    const delta = positiveMod(sweepAngle - baseAngle, twoPi);
    const ping = Math.exp(-delta * 1.45);
    const glowAlpha = 0.18 + ping * 0.82;

    // Ping halo
    const pingRadius = (10 + ping * 18) * unit;
    const halo = ctx.createRadialGradient(tx, ty, 0, tx, ty, pingRadius);
    halo.addColorStop(0, `rgba(230, 255, 240, ${(glowAlpha * 0.85).toFixed(3)})`);
    halo.addColorStop(0.45, `rgba(28, 255, 136, ${(glowAlpha * 0.42).toFixed(3)})`);
    halo.addColorStop(1, 'rgba(28, 255, 136, 0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(tx, ty, pingRadius, 0, twoPi);
    ctx.fill();

    // Target blip dot + corner bracket
    ctx.fillStyle = ping > 0.45 ? palette.core : palette.mint;
    ctx.beginPath();
    ctx.arc(tx, ty, (2.4 + ping * 2.4) * unit, 0, twoPi);
    ctx.fill();

    const box = 7.5 * unit;
    ctx.strokeStyle = `rgba(136, 255, 190, ${(0.25 + ping * 0.75).toFixed(3)})`;
    ctx.lineWidth = 1.3 * unit;
    ctx.strokeRect(tx - box, ty - box, box * 2, box * 2);

    ctx.textAlign = 'left';
    ctx.fillStyle = `rgba(230, 255, 240, ${(0.32 + ping * 0.68).toFixed(3)})`;
    ctx.font = `${Math.max(9, Math.round(10.5 * unit))}px "JetBrains Mono", Consolas, monospace`;
    ctx.fillText(`T-${String(seed).padStart(2, '0')}`, tx + box + 4 * unit, ty);
  }

  // Razor-bright leading sweep ray
  ctx.strokeStyle = palette.core;
  ctx.lineWidth = 2.6 * unit;
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.lineTo(cx + Math.cos(sweepAngle) * radius, cy + Math.sin(sweepAngle) * radius);
  ctx.stroke();

  // Center emitter hub
  ctx.fillStyle = palette.core;
  ctx.beginPath();
  ctx.arc(cx, cy, 3.8 * unit, 0, twoPi);
  ctx.fill();

  // Interactive pointer target lock reticle (convert bottom-up WebGL UV -> top-down Canvas2D Y)
  if (pointer[2] > 0.5) {
    const px = pointer[0] * width;
    const py = (1 - pointer[1]) * height;
    const retR = 16 * unit;
    ctx.strokeStyle = palette.core;
    ctx.lineWidth = 1.6 * unit;
    ctx.beginPath();
    ctx.arc(px, py, retR, 0, twoPi);
    ctx.moveTo(px - retR * 1.4, py);
    ctx.lineTo(px - retR * 0.5, py);
    ctx.moveTo(px + retR * 0.5, py);
    ctx.lineTo(px + retR * 1.4, py);
    ctx.moveTo(px, py - retR * 1.4);
    ctx.lineTo(px, py - retR * 0.5);
    ctx.moveTo(px, py + retR * 0.5);
    ctx.lineTo(px, py + retR * 1.4);
    ctx.stroke();
  }

  ctx.restore();
}

const tacticalSonarDesign: DesignDefinition = {
  id: 'tactical-sonar',
  name: 'Tactical Sonar',
  description: 'Canvas2D P31 phosphor radar scope with decaying sweep trails and ping targets.',
  kind: 'canvas',
  order: 3,
  defaultView: 'amalgamation',
  spec: {
    palette: {
      background: '#020805',
      cyan: '#1cff88',
      mint: '#88ffbe',
      cobalt: '#0d7a47',
      violet: '#38e89e',
      core: '#e6fff0',
      asciiLow: '#0d3d23',
      asciiHigh: '#63ffa8',
    },
    ascii: {
      ramp: '@#%*+=-:.',
      cellHeight: 11,
      colorMix: 0.72,
      edgeThreshold: 0.24,
    },
    pixel: {
      pixelSize: 5,
      ditherStrength: 0.9,
    },
    crt: {
      bloomStrength: 0.8,
      scanlines: 0.48,
      curvature: 0.06,
      phosphorMask: 0.32,
    },
  },
  params: [
    { key: 'sweepSpeed', label: 'Sweep Speed', min: 0.2, max: 2.5, step: 0.05, defaultValue: 0.9 },
    {
      key: 'targetCount',
      label: 'Targets',
      min: 4,
      max: 18,
      step: 1,
      defaultValue: 10,
      format: (v) => String(Math.round(v)),
    },
    { key: 'trailArc', label: 'Trail Decay', min: 0.25, max: 0.95, step: 0.05, defaultValue: 0.62 },
  ],
  renderCanvas: renderSonarCanvas,
};

export default tacticalSonarDesign;
