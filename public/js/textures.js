/**
 * Genera texturas procedurales de alta calidad para los palitos de fósforo,
 * aureolas de selección, llamas y chispas.
 * @param {Phaser.Scene} scene
 */
export function ensureGameTextures(scene) {
  createMatchstickTexture(scene);
  createMatchGlowTexture(scene);
  createSparkTexture(scene);
  createFlameTexture(scene);
  createMatchboxTexture(scene);
}

function createMatchstickTexture(scene) {
  if (scene.textures.exists('matchstick')) return;

  const w = 52;
  const h = 190;
  const tex = scene.textures.createCanvas('matchstick', w, h);
  const ctx = tex.getContext();

  const cx = w / 2;
  const stickWidth = 13;
  const stickLeft = cx - stickWidth / 2;
  const stickTop = 34;
  const stickHeight = 142;

  // Sombra suave proyectada sobre el paño
  ctx.save();
  ctx.fillStyle = 'rgba(0, 0, 0, 0.34)';
  roundRect(ctx, stickLeft + 4, stickTop + 6, stickWidth, stickHeight, 3);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(cx + 4, 30 + 6, 11.5, 16.5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Cuerpo de madera del fósforo con degradado y veta
  const woodGrad = ctx.createLinearGradient(stickLeft, 0, stickLeft + stickWidth, 0);
  woodGrad.addColorStop(0, '#c69353');
  woodGrad.addColorStop(0.28, '#edd09b');
  woodGrad.addColorStop(0.65, '#dfb87a');
  woodGrad.addColorStop(1, '#ae793e');

  ctx.fillStyle = woodGrad;
  roundRect(ctx, stickLeft, stickTop, stickWidth, stickHeight, 2.5);
  ctx.fill();

  // Vetas sutiles de la madera
  ctx.strokeStyle = 'rgba(130, 82, 34, 0.22)';
  ctx.lineWidth = 1;
  for (let i = 0; i < 4; i++) {
    const x = stickLeft + 2.5 + i * 2.6;
    ctx.beginPath();
    ctx.moveTo(x, stickTop + 8);
    ctx.lineTo(x + (i % 2 === 0 ? 0.8 : -0.6), stickTop + stickHeight - 5);
    ctx.stroke();
  }

  // Ligero oscurecimiento en el cuello bajo la cabeza de fósforo
  const neckGrad = ctx.createLinearGradient(0, stickTop - 2, 0, stickTop + 14);
  neckGrad.addColorStop(0, 'rgba(68, 28, 16, 0.55)');
  neckGrad.addColorStop(1, 'rgba(68, 28, 16, 0)');
  ctx.fillStyle = neckGrad;
  ctx.fillRect(stickLeft, stickTop, stickWidth, 14);

  // Cabeza roja de fósforo (forma ovalada de gota)
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(cx, 10);
  ctx.bezierCurveTo(cx + 13, 10, cx + 12.5, 34, cx + 6.5, 42);
  ctx.quadraticCurveTo(cx, 45, cx - 6.5, 42);
  ctx.bezierCurveTo(cx - 12.5, 34, cx - 13, 10, cx, 10);
  ctx.closePath();

  const headGrad = ctx.createRadialGradient(cx - 3.5, 21, 2, cx, 26, 18);
  headGrad.addColorStop(0, '#ff785a');
  headGrad.addColorStop(0.35, '#df3424');
  headGrad.addColorStop(0.85, '#9d1812');
  headGrad.addColorStop(1, '#680d09');

  ctx.fillStyle = headGrad;
  ctx.fill();

  // Textura granulada sutil de la pólvora/fósforo
  ctx.fillStyle = 'rgba(255, 210, 175, 0.16)';
  const specks = [
    [-4, 22, 1.1],
    [3, 19, 1.0],
    [5, 29, 1.2],
    [-3, 33, 0.9],
    [1, 25, 1.1],
  ];
  for (const [dx, y, r] of specks) {
    ctx.beginPath();
    ctx.arc(cx + dx, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Brillo especular en la cabeza roja
  ctx.fillStyle = 'rgba(255, 236, 220, 0.38)';
  ctx.beginPath();
  ctx.ellipse(cx - 3.5, 20, 2.2, 5.2, -0.22, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  tex.refresh();
}

function createMatchGlowTexture(scene) {
  if (scene.textures.exists('match-glow')) return;

  const w = 78;
  const h = 216;
  const tex = scene.textures.createCanvas('match-glow', w, h);
  const ctx = tex.getContext();

  const grad = ctx.createRadialGradient(w / 2, h / 2 - 8, 8, w / 2, h / 2 - 4, 96);
  grad.addColorStop(0, 'rgba(255, 204, 88, 0.65)');
  grad.addColorStop(0.5, 'rgba(245, 158, 11, 0.24)');
  grad.addColorStop(1, 'rgba(245, 158, 11, 0)');

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);
  tex.refresh();
}

function createSparkTexture(scene) {
  if (scene.textures.exists('spark')) return;

  const size = 24;
  const tex = scene.textures.createCanvas('spark', size, size);
  const ctx = tex.getContext();

  const grad = ctx.createRadialGradient(size / 2, size / 2, 1, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(255, 250, 210, 1)');
  grad.addColorStop(0.4, 'rgba(255, 162, 48, 0.9)');
  grad.addColorStop(1, 'rgba(255, 80, 15, 0)');

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  tex.refresh();
}

function createFlameTexture(scene) {
  if (scene.textures.exists('flame')) return;

  const w = 36;
  const h = 52;
  const tex = scene.textures.createCanvas('flame', w, h);
  const ctx = tex.getContext();
  const cx = w / 2;

  // Halo exterior naranja
  const outer = ctx.createRadialGradient(cx, 33, 2, cx, 30, 18);
  outer.addColorStop(0, 'rgba(255, 235, 150, 0.95)');
  outer.addColorStop(0.55, 'rgba(255, 118, 25, 0.78)');
  outer.addColorStop(1, 'rgba(255, 60, 0, 0)');
  ctx.fillStyle = outer;
  ctx.fillRect(0, 0, w, h);

  // Silueta de flama
  ctx.beginPath();
  ctx.moveTo(cx, 6);
  ctx.bezierCurveTo(cx + 12, 22, cx + 11, 40, cx, 45);
  ctx.bezierCurveTo(cx - 11, 40, cx - 12, 22, cx, 6);
  ctx.closePath();

  const flameGrad = ctx.createLinearGradient(0, 8, 0, 45);
  flameGrad.addColorStop(0, '#fff7cc');
  flameGrad.addColorStop(0.45, '#ffb703');
  flameGrad.addColorStop(1, '#e85d04');
  ctx.fillStyle = flameGrad;
  ctx.fill();

  // Núcleo brillante
  ctx.beginPath();
  ctx.ellipse(cx, 33, 4, 8, 0, 0, Math.PI * 2);
  ctx.fillStyle = '#ffffff';
  ctx.fill();

  tex.refresh();
}

function createMatchboxTexture(scene) {
  if (scene.textures.exists('matchbox')) return;

  const w = 152;
  const h = 88;
  const tex = scene.textures.createCanvas('matchbox', w, h);
  const ctx = tex.getContext();

  // Sombra
  ctx.fillStyle = 'rgba(0, 0, 0, 0.36)';
  roundRect(ctx, 8, 10, w - 12, h - 12, 8);
  ctx.fill();

  // Banda raspadora inferior
  ctx.fillStyle = '#3b241d';
  roundRect(ctx, 4, 60, w - 12, 20, 4);
  ctx.fill();

  // Tapa vintage de caja de fósforos
  const boxGrad = ctx.createLinearGradient(0, 4, 0, 68);
  boxGrad.addColorStop(0, '#f4e4c1');
  boxGrad.addColorStop(1, '#e3cb98');
  ctx.fillStyle = boxGrad;
  roundRect(ctx, 4, 4, w - 12, 62, 6);
  ctx.fill();

  // Marco rojo clásico
  ctx.strokeStyle = '#b92b27';
  ctx.lineWidth = 3;
  roundRect(ctx, 10, 10, w - 24, 50, 4);
  ctx.stroke();

  ctx.fillStyle = '#8b1e1b';
  ctx.font = 'bold 14px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.fillText('FÓSFOROS', (w - 4) / 2, 30);

  ctx.fillStyle = '#2d1c14';
  ctx.font = 'bold 11px sans-serif';
  ctx.fillText('NIM · 3 · 5 · 7', (w - 4) / 2, 49);

  tex.refresh();
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}
