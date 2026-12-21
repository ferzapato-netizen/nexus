import * as THREE from 'three';

export interface ProceduralTexturePack {
  asphaltMap: THREE.CanvasTexture;
  asphaltRoughnessMap: THREE.CanvasTexture;
  asphaltNormalMap: THREE.CanvasTexture;
  concreteNormalMap: THREE.CanvasTexture;
  tunnelWallMap: THREE.CanvasTexture;
  tunnelNormalMap: THREE.CanvasTexture;
  carbonMap: THREE.CanvasTexture;
  carbonNormalMap: THREE.CanvasTexture;
  tireNormalMap: THREE.CanvasTexture;
  towerMap: THREE.CanvasTexture;
  towerEmissiveMap: THREE.CanvasTexture;
  stainedGlassMap: THREE.CanvasTexture;
  digitalGridMap: THREE.CanvasTexture;
  matrixColumnMap: THREE.CanvasTexture;
  techSignMap: THREE.CanvasTexture;
  beamGlowMap: THREE.CanvasTexture;
  mistMap: THREE.CanvasTexture;
  sprayMap: THREE.CanvasTexture;
  contactShadowMap: THREE.CanvasTexture;
  markAllNeedsUpdate: () => void;
  dispose: () => void;
}

function makeCanvas(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('2D canvas context unavailable');
  }
  return [canvas, ctx];
}

function finalizeColorTexture(
  canvas: HTMLCanvasElement,
  anisotropy: number,
  repeatX = 1,
  repeatY = 1,
  wrap: THREE.Wrapping = THREE.RepeatWrapping
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = wrap;
  tex.wrapT = wrap;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

function finalizeDataTexture(
  canvas: HTMLCanvasElement,
  anisotropy: number,
  repeatX = 1,
  repeatY = 1
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Converts a grayscale height canvas into a tangent-space RGB normal map canvas.
 */
function heightCanvasToNormalCanvas(
  srcCanvas: HTMLCanvasElement,
  strength: number
): HTMLCanvasElement {
  const w = srcCanvas.width;
  const h = srcCanvas.height;
  const srcCtx = srcCanvas.getContext('2d')!;
  const src = srcCtx.getImageData(0, 0, w, h).data;

  const [outCanvas, outCtx] = makeCanvas(w, h);
  const outImg = outCtx.createImageData(w, h);
  const dst = outImg.data;

  const sample = (x: number, y: number): number => {
    const wx = ((x % w) + w) % w;
    const wy = ((y % h) + h) % h;
    return src[(wy * w + wx) * 4] / 255;
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const hL = sample(x - 1, y);
      const hR = sample(x + 1, y);
      const hD = sample(x, y + 1);
      const hU = sample(x, y - 1);

      const dx = (hL - hR) * strength;
      const dy = (hU - hD) * strength;
      const dz = 1.0;
      const invLen = 1 / Math.hypot(dx, dy, dz);

      const idx = (y * w + x) * 4;
      dst[idx] = Math.round((dx * invLen * 0.5 + 0.5) * 255);
      dst[idx + 1] = Math.round((dy * invLen * 0.5 + 0.5) * 255);
      dst[idx + 2] = Math.round((dz * invLen * 0.5 + 0.5) * 255);
      dst[idx + 3] = 255;
    }
  }

  outCtx.putImageData(outImg, 0, 0);
  return outCanvas;
}

export function createProceduralTexturePack(maxAnisotropy: number): ProceduralTexturePack {
  const aniso = Math.min(Math.max(1, maxAnisotropy), 8);

  // 1. Weathered Wet Slate Cyber-Asphalt (legible mineral aggregate + tire tracks + high-speed lane markings)
  const [roadC, roadCtx] = makeCanvas(512, 512);
  roadCtx.fillStyle = '#202632';
  roadCtx.fillRect(0, 0, 512, 512);

  // Fine mineral stone aggregate
  for (let i = 0; i < 11000; i++) {
    const x = Math.abs((Math.sin(i * 12.9898) * 43758.5453) % 1) * 512;
    const y = Math.abs((Math.sin(i * 78.233) * 19341.123) % 1) * 512;
    const v = 26 + ((i * 7) % 22);
    roadCtx.fillStyle = `rgb(${v}, ${v + 4}, ${v + 9})`;
    roadCtx.fillRect(x, y, 1.6, 1.6);
  }

  // Longitudinal rubbered-in tire channels & damp water sheen streaks
  for (const cx of [146, 366]) {
    const grad = roadCtx.createLinearGradient(cx - 64, 0, cx + 64, 0);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(0.5, 'rgba(42, 52, 68, 0.56)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    roadCtx.fillStyle = grad;
    roadCtx.fillRect(cx - 64, 0, 128, 512);
  }

  // Longitudinal rain drain streaks for high-speed surface read
  for (let i = 0; i < 42; i++) {
    const lx = Math.abs((Math.sin(i * 29.1) * 7193.7) % 1) * 470 + 21;
    roadCtx.fillStyle = i % 2 === 0 ? 'rgba(54, 68, 88, 0.28)' : 'rgba(14, 18, 24, 0.42)';
    roadCtx.fillRect(lx, 0, 1.5 + (i % 2), 512);
  }

  // Expansion joints across wet asphalt slabs
  roadCtx.fillStyle = 'rgba(10, 12, 18, 0.78)';
  for (let y = 0; y < 512; y += 128) {
    roadCtx.fillRect(0, y, 512, 2.5);
  }

  // Center crisp lane dashes + subtle NEXUS emerald telemetry ticks
  for (let y = 10; y < 512; y += 64) {
    roadCtx.fillStyle = 'rgba(222, 232, 245, 0.86)';
    roadCtx.fillRect(253, y, 6, 30);
    roadCtx.fillStyle = 'rgba(0, 224, 142, 0.65)';
    roadCtx.fillRect(254, y + 34, 4, 8);
  }

  // High-speed outer shoulder stripes & dashes (clear boundary readability on dark turns)
  roadCtx.fillStyle = 'rgba(214, 226, 242, 0.84)';
  roadCtx.fillRect(24, 0, 5, 512);
  roadCtx.fillRect(483, 0, 5, 512);

  for (let y = 4; y < 512; y += 32) {
    roadCtx.fillStyle = 'rgba(230, 238, 248, 0.88)';
    roadCtx.fillRect(9, y, 9, 17);
    roadCtx.fillRect(494, y, 9, 17);
  }

  // Roughness map: mirror puddles (#141414) contrasted against damp rough aggregate (#ababab)
  const [roughC, roughCtx] = makeCanvas(512, 512);
  roughCtx.fillStyle = '#a4a4a4';
  roughCtx.fillRect(0, 0, 512, 512);

  for (const cx of [146, 366]) {
    const chGrad = roughCtx.createLinearGradient(cx - 60, 0, cx + 60, 0);
    chGrad.addColorStop(0, 'rgba(164,164,164,0)');
    chGrad.addColorStop(0.5, 'rgba(30,30,30,0.92)');
    chGrad.addColorStop(1, 'rgba(164,164,164,0)');
    roughCtx.fillStyle = chGrad;
    roughCtx.fillRect(cx - 60, 0, 120, 512);
  }

  for (let i = 0; i < 68; i++) {
    const rx = Math.abs(Math.sin(i * 41.3)) * 430 + 41;
    const ry = Math.abs(Math.cos(i * 19.7)) * 512;
    const rw = 20 + (i % 44);
    const rh = 72 + (i % 160);
    const pGrad = roughCtx.createRadialGradient(rx, ry, 4, rx, ry, rh * 0.56);
    pGrad.addColorStop(0, '#141414');
    pGrad.addColorStop(0.55, '#3b3b3b');
    pGrad.addColorStop(1, 'rgba(164,164,164,0)');
    roughCtx.fillStyle = pGrad;
    roughCtx.fillRect(rx - rw, ry - rh * 0.5, rw * 2, rh);
  }

  // Asphalt micro-height -> normal map with longitudinal rain grooves
  const [asphHeightC, asphHeightCtx] = makeCanvas(256, 256);
  asphHeightCtx.fillStyle = '#808080';
  asphHeightCtx.fillRect(0, 0, 256, 256);
  for (let x = 0; x < 256; x += 8) {
    asphHeightCtx.fillStyle = x % 16 === 0 ? '#747474' : '#8a8a8a';
    asphHeightCtx.fillRect(x, 0, 2, 256);
  }
  for (let i = 0; i < 6500; i++) {
    const px = Math.abs((Math.sin(i * 19.13) * 14921.3) % 1) * 256;
    const py = Math.abs((Math.cos(i * 47.71) * 29143.7) % 1) * 256;
    const hVal = 92 + ((i * 13) % 78);
    asphHeightCtx.fillStyle = `rgb(${hVal},${hVal},${hVal})`;
    asphHeightCtx.fillRect(px, py, 1.5, 1.5);
  }
  asphHeightCtx.fillStyle = '#363636';
  for (let y = 0; y < 256; y += 64) {
    asphHeightCtx.fillRect(0, y, 256, 2);
  }
  const asphNormalC = heightCanvasToNormalCanvas(asphHeightC, 1.85);

  // 2. Weathered Brutalist Concrete & Industrial Fluted Stone Normal Map
  const [concHeightC, concHeightCtx] = makeCanvas(256, 256);
  concHeightCtx.fillStyle = '#808080';
  concHeightCtx.fillRect(0, 0, 256, 256);
  for (let x = 0; x < 256; x += 32) {
    concHeightCtx.fillStyle = '#b8b8b8';
    concHeightCtx.fillRect(x, 0, 3, 256);
    concHeightCtx.fillStyle = '#525252';
    concHeightCtx.fillRect(x + 3, 0, 2, 256);
  }
  concHeightCtx.fillStyle = '#444444';
  for (let y = 0; y < 256; y += 64) {
    concHeightCtx.fillRect(0, y, 256, 3);
    concHeightCtx.fillStyle = '#a0a0a0';
    concHeightCtx.fillRect(0, y + 3, 256, 1.5);
    concHeightCtx.fillStyle = '#444444';
  }
  for (let i = 0; i < 4200; i++) {
    const px = Math.abs((Math.sin(i * 31.7) * 9143.1) % 1) * 256;
    const py = Math.abs((Math.cos(i * 13.9) * 18271.3) % 1) * 256;
    const g = 104 + ((i * 7) % 44);
    concHeightCtx.fillStyle = `rgba(${g},${g},${g},0.48)`;
    concHeightCtx.fillRect(px, py, 2, 2);
  }
  const concNormalC = heightCanvasToNormalCanvas(concHeightC, 2.3);

  // 2b. High-Speed Ribbed Industrial Tunnel Cladding (visible metallic slats inside tunnels)
  const [tunC, tunCtx] = makeCanvas(256, 256);
  const [tunHC, tunHCtx] = makeCanvas(256, 256);
  tunCtx.fillStyle = '#1b2230';
  tunCtx.fillRect(0, 0, 256, 256);
  tunHCtx.fillStyle = '#7c7c7c';
  tunHCtx.fillRect(0, 0, 256, 256);

  // Longitudinal ribbed metal slats running along tunnel length
  for (let y = 0; y < 256; y += 16) {
    const shade = y % 32 === 0 ? '#2b364a' : '#202838';
    tunCtx.fillStyle = shade;
    tunCtx.fillRect(0, y + 2, 256, 12);
    tunCtx.fillStyle = '#0e131c';
    tunCtx.fillRect(0, y, 256, 2);

    tunHCtx.fillStyle = y % 32 === 0 ? '#b2b2b2' : '#949494';
    tunHCtx.fillRect(0, y + 2, 256, 12);
    tunHCtx.fillStyle = '#303030';
    tunHCtx.fillRect(0, y, 256, 2);
  }
  // Vertical gantry seam dividers
  for (let x = 0; x < 256; x += 64) {
    tunCtx.fillStyle = '#0e121a';
    tunCtx.fillRect(x, 0, 4, 256);
    tunHCtx.fillStyle = '#282828';
    tunHCtx.fillRect(x, 0, 4, 256);
  }
  const tunNormalC = heightCanvasToNormalCanvas(tunHC, 2.4);

  // 3. Woven Carbon Fiber albedo + normal map
  const [carbC, carbCtx] = makeCanvas(128, 128);
  const [carbHC, carbHCtx] = makeCanvas(128, 128);
  carbCtx.fillStyle = '#0b0d12';
  carbCtx.fillRect(0, 0, 128, 128);
  carbHCtx.fillStyle = '#606060';
  carbHCtx.fillRect(0, 0, 128, 128);
  for (let y = 0; y < 128; y += 8) {
    for (let x = 0; x < 128; x += 8) {
      const parity = ((x + y) / 8) % 2 === 0;
      carbCtx.fillStyle = parity ? '#191d27' : '#0f1219';
      carbCtx.fillRect(x, y, 7, 7);
      carbCtx.fillStyle = parity ? '#242936' : '#080a0e';
      carbCtx.fillRect(x + 1, y + 1, 3, 3);

      carbHCtx.fillStyle = parity ? '#c8c8c8' : '#787878';
      carbHCtx.fillRect(x, y, 6, 6);
    }
  }
  const carbNormalC = heightCanvasToNormalCanvas(carbHC, 2.0);

  // Radial Tire Tread height -> normal map
  const [tireHC, tireHCtx] = makeCanvas(128, 128);
  tireHCtx.fillStyle = '#909090';
  tireHCtx.fillRect(0, 0, 128, 128);
  tireHCtx.fillStyle = '#343434';
  for (let y = 0; y < 128; y += 16) {
    tireHCtx.fillRect(26, y, 76, 4);
    tireHCtx.fillRect(16, y + 8, 28, 3);
    tireHCtx.fillRect(84, y + 8, 28, 3);
  }
  const tireNormalC = heightCanvasToNormalCanvas(tireHC, 2.2);

  // 4. Micro-Scale Monumental Megastructure Facade (clear architectural bays + saturated windows)
  const [towC, towCtx] = makeCanvas(512, 1024);
  const [towEmC, towEmCtx] = makeCanvas(512, 1024);
  towCtx.fillStyle = '#18202c';
  towCtx.fillRect(0, 0, 512, 1024);
  towEmCtx.fillStyle = '#000000';
  towEmCtx.fillRect(0, 0, 512, 1024);

  // Heavy structural vertical pilasters & horizontal mechanical trusses
  for (let x = 0; x < 512; x += 32) {
    towCtx.fillStyle = x % 128 === 0 ? '#273244' : '#1e2736';
    towCtx.fillRect(x, 0, x % 128 === 0 ? 8 : 4, 1024);
  }
  for (let y = 0; y < 1024; y += 128) {
    towCtx.fillStyle = '#0e131b';
    towCtx.fillRect(0, y, 512, 10);
    towCtx.fillStyle = '#2d394f';
    towCtx.fillRect(0, y + 10, 512, 3);
  }

  // Dense tiny architectural window bays (32 columns x 76 floors) with crisp non-clipping luminance
  for (let row = 0; row < 76; row++) {
    if (row % 10 === 0) continue; // mechanical dark floor band
    for (let col = 0; col < 32; col++) {
      const hash = Math.abs(Math.sin(row * 17.31 + col * 91.7 + row * col * 0.13));
      const wx = 10 + col * 16;
      const wy = 5 + row * 13.4;

      // Dark glass bay framing
      towCtx.fillStyle = '#0c1018';
      towCtx.fillRect(wx, wy, 9, 5);

      if (hash > 0.78) {
        const wColor =
          hash > 0.98
            ? '#d93255'
            : hash > 0.945
              ? '#24cc8e'
              : hash > 0.89
                ? '#7e6fc4'
                : hash > 0.83
                  ? '#cbb898'
                  : '#b2c8e0';
        towCtx.fillStyle = wColor;
        towCtx.fillRect(wx + 1, wy + 1, 7, 3);
        towEmCtx.fillStyle = wColor;
        towEmCtx.fillRect(wx + 1, wy + 1, 7, 3);
      }
    }
  }

  // 5. Gothic Stained Glass Rose / Lancet texture (deep cathedral jewel tones with heavy dark mullions)
  const [glassC, glassCtx] = makeCanvas(256, 512);
  glassCtx.fillStyle = '#05060b';
  glassCtx.fillRect(0, 0, 256, 512);
  const shardColors = ['#1e1b4b', '#4c1d95', '#2563eb', '#881337', '#065f46', '#1e293b'];
  for (let y = 16; y < 496; y += 32) {
    for (let x = 16; x < 240; x += 32) {
      const idx = Math.floor(Math.abs(Math.sin(x * 0.13 + y * 0.07)) * shardColors.length);
      glassCtx.fillStyle = shardColors[idx % shardColors.length];
      glassCtx.beginPath();
      glassCtx.moveTo(x + 14, y);
      glassCtx.lineTo(x + 28, y + 14);
      glassCtx.lineTo(x + 14, y + 28);
      glassCtx.lineTo(x, y + 14);
      glassCtx.closePath();
      glassCtx.fill();
      glassCtx.strokeStyle = '#05060b';
      glassCtx.lineWidth = 4;
      glassCtx.stroke();
    }
  }
  glassCtx.fillStyle = '#0a0c14';
  glassCtx.fillRect(122, 0, 12, 512);
  glassCtx.strokeStyle = '#111520';
  glassCtx.lineWidth = 10;
  glassCtx.strokeRect(6, 6, 244, 500);

  // 6. Matrix / Digital Reality Grid texture (used only in Corrupt Reality chasm & boost pads)
  const [digC, digCtx] = makeCanvas(256, 256);
  digCtx.fillStyle = '#030807';
  digCtx.fillRect(0, 0, 256, 256);
  digCtx.strokeStyle = 'rgba(0, 224, 138, 0.34)';
  digCtx.lineWidth = 1;
  for (let i = 0; i <= 256; i += 32) {
    digCtx.beginPath();
    digCtx.moveTo(i, 0);
    digCtx.lineTo(i, 256);
    digCtx.stroke();
    digCtx.beginPath();
    digCtx.moveTo(0, i);
    digCtx.lineTo(256, i);
    digCtx.stroke();
  }
  digCtx.fillStyle = 'rgba(0, 230, 142, 0.78)';
  digCtx.font = 'bold 14px monospace';
  const glyphs = ['01', 'NX', '7F', 'A9', 'DS', '00', 'FF', '9C'];
  for (let y = 22; y < 256; y += 32) {
    for (let x = 6; x < 256; x += 64) {
      const g = glyphs[(x + y) % glyphs.length];
      digCtx.fillText(g, x, y);
    }
  }

  // 7. Vertical Matrix Code Rain Column texture (Corrupt Reality pillars, rich emerald without white clipping)
  const [matC, matCtx] = makeCanvas(256, 512);
  matCtx.clearRect(0, 0, 256, 512);
  const bgFade = matCtx.createLinearGradient(0, 0, 0, 512);
  bgFade.addColorStop(0, 'rgba(0, 18, 12, 0.0)');
  bgFade.addColorStop(0.2, 'rgba(0, 28, 19, 0.62)');
  bgFade.addColorStop(0.85, 'rgba(0, 42, 28, 0.72)');
  bgFade.addColorStop(1, 'rgba(0, 18, 12, 0.0)');
  matCtx.fillStyle = bgFade;
  matCtx.fillRect(0, 0, 256, 512);

  matCtx.font = 'bold 16px monospace';
  const colGlyphs = ['0', '1', 'N', 'X', '9', 'A', 'F', '7', ':', '/', '|', 'Σ', 'Δ', '8'];
  for (let cx = 12; cx < 248; cx += 24) {
    const colSeed = cx * 0.37;
    for (let cy = 18; cy < 498; cy += 18) {
      const v = Math.abs(Math.sin(colSeed + cy * 0.19));
      if (v > 0.3) {
        const edgeFade = Math.sin((cy / 512) * Math.PI);
        const bright = v > 0.91;
        matCtx.fillStyle = bright
          ? `rgba(145, 240, 198, ${0.88 * edgeFade})`
          : `rgba(0, 224, 138, ${(0.32 + v * 0.48) * edgeFade})`;
        const ch = colGlyphs[Math.floor((cx + cy * 3) % colGlyphs.length)];
        matCtx.fillText(ch, cx, cy);
      }
    }
  }

  // 8. Restrained Vertical Cyberpunk Architectural Signage Atlas (preserves true saturated color)
  const [signC, signCtx] = makeCanvas(256, 512);
  signCtx.fillStyle = '#07090f';
  signCtx.fillRect(0, 0, 256, 512);
  const bands = [
    { x: 10, w: 54, col: '#d91c3c', label: 'SECTOR//01' },
    { x: 74, w: 54, col: '#7447cc', label: 'NEXUS-CORE' },
    { x: 138, w: 54, col: '#b8cae0', label: 'SIGNAL:ERR' },
    { x: 202, w: 44, col: '#00b874', label: 'NODE//09' },
  ];
  for (const b of bands) {
    signCtx.strokeStyle = b.col;
    signCtx.lineWidth = 3;
    signCtx.strokeRect(b.x, 14, b.w, 484);
    signCtx.fillStyle = b.col;
    signCtx.fillRect(b.x + 8, 28, b.w - 16, 16);
    signCtx.fillRect(b.x + 8, 468, b.w - 16, 16);
    signCtx.font = 'bold 18px monospace';
    for (let k = 0; k < b.label.length; k++) {
      signCtx.fillText(b.label[k], b.x + b.w * 0.5 - 6, 86 + k * 34);
    }
  }

  // 9. Soft Volumetric Light Shaft Alpha Texture
  const [beamC, beamCtx] = makeCanvas(128, 256);
  const horizBeam = beamCtx.createLinearGradient(0, 0, 128, 0);
  horizBeam.addColorStop(0, 'rgba(255,255,255,0)');
  horizBeam.addColorStop(0.5, 'rgba(255,255,255,1)');
  horizBeam.addColorStop(1, 'rgba(255,255,255,0)');
  beamCtx.fillStyle = horizBeam;
  beamCtx.fillRect(0, 0, 128, 256);
  beamCtx.globalCompositeOperation = 'destination-in';
  const vertBeam = beamCtx.createLinearGradient(0, 0, 0, 256);
  vertBeam.addColorStop(0, 'rgba(255,255,255,0.0)');
  vertBeam.addColorStop(0.35, 'rgba(255,255,255,0.8)');
  vertBeam.addColorStop(1, 'rgba(255,255,255,0.0)');
  beamCtx.fillStyle = vertBeam;
  beamCtx.fillRect(0, 0, 128, 256);
  beamCtx.globalCompositeOperation = 'source-over';

  // 10. Ground Mist Texture
  const [mistC, mistCtx] = makeCanvas(256, 256);
  const mGrad = mistCtx.createRadialGradient(128, 128, 12, 128, 128, 124);
  mGrad.addColorStop(0, 'rgba(255, 255, 255, 0.58)');
  mGrad.addColorStop(0.45, 'rgba(255, 255, 255, 0.24)');
  mGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
  mistCtx.fillStyle = mGrad;
  mistCtx.fillRect(0, 0, 256, 256);

  // 11. Wet Tire Wake Spray Plume Texture (soft billowing mist behind high-speed rear wheels)
  const [sprayC, sprayCtx] = makeCanvas(128, 128);
  for (let i = 0; i < 6; i++) {
    const cx = 64 + Math.sin(i * 1.9) * 16;
    const cy = 64 + Math.cos(i * 2.3) * 14;
    const r = 34 + (i % 3) * 10;
    const sGrad = sprayCtx.createRadialGradient(cx, cy, 4, cx, cy, r);
    sGrad.addColorStop(0, 'rgba(210, 224, 238, 0.34)');
    sGrad.addColorStop(0.6, 'rgba(176, 194, 214, 0.14)');
    sGrad.addColorStop(1, 'rgba(176, 194, 214, 0)');
    sprayCtx.fillStyle = sGrad;
    sprayCtx.fillRect(0, 0, 128, 128);
  }

  // 12. Contact Shadow radial texture
  const [shadC, shadCtx] = makeCanvas(256, 256);
  const sGrad = shadCtx.createRadialGradient(128, 128, 22, 128, 128, 124);
  sGrad.addColorStop(0, 'rgba(0, 0, 0, 0.96)');
  sGrad.addColorStop(0.55, 'rgba(0, 0, 0, 0.62)');
  sGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  shadCtx.fillStyle = sGrad;
  shadCtx.fillRect(0, 0, 256, 256);

  const asphaltMap = finalizeColorTexture(roadC, aniso, 1, 1);
  const asphaltRoughnessMap = finalizeDataTexture(roughC, aniso, 1, 1);
  const asphaltNormalMap = finalizeDataTexture(asphNormalC, aniso, 1, 1);
  const concreteNormalMap = finalizeDataTexture(concNormalC, aniso, 2, 3);
  const tunnelWallMap = finalizeColorTexture(tunC, aniso, 2, 2);
  const tunnelNormalMap = finalizeDataTexture(tunNormalC, aniso, 2, 2);
  const carbonMap = finalizeColorTexture(carbC, aniso, 6, 6);
  const carbonNormalMap = finalizeDataTexture(carbNormalC, aniso, 6, 6);
  const tireNormalMap = finalizeDataTexture(tireNormalC, aniso, 1, 6);
  const towerMap = finalizeColorTexture(towC, aniso, 1, 2);
  const towerEmissiveMap = finalizeColorTexture(towEmC, aniso, 1, 2);
  const stainedGlassMap = finalizeColorTexture(glassC, aniso, 1, 1);
  const digitalGridMap = finalizeColorTexture(digC, aniso, 2, 2);
  const matrixColumnMap = finalizeColorTexture(matC, aniso, 1, 1, THREE.ClampToEdgeWrapping);
  const techSignMap = finalizeColorTexture(signC, aniso, 1, 1, THREE.ClampToEdgeWrapping);
  const beamGlowMap = finalizeColorTexture(beamC, 1, 1, 1, THREE.ClampToEdgeWrapping);
  const mistMap = finalizeColorTexture(mistC, 1, 1, 1, THREE.ClampToEdgeWrapping);
  const sprayMap = finalizeColorTexture(sprayC, 1, 1, 1, THREE.ClampToEdgeWrapping);
  const contactShadowMap = finalizeColorTexture(shadC, 1, 1, 1, THREE.ClampToEdgeWrapping);

  return {
    asphaltMap,
    asphaltRoughnessMap,
    asphaltNormalMap,
    concreteNormalMap,
    tunnelWallMap,
    tunnelNormalMap,
    carbonMap,
    carbonNormalMap,
    tireNormalMap,
    towerMap,
    towerEmissiveMap,
    stainedGlassMap,
    digitalGridMap,
    matrixColumnMap,
    techSignMap,
    beamGlowMap,
    mistMap,
    sprayMap,
    contactShadowMap,
    markAllNeedsUpdate: () => {
      asphaltMap.needsUpdate = true;
      asphaltRoughnessMap.needsUpdate = true;
      asphaltNormalMap.needsUpdate = true;
      concreteNormalMap.needsUpdate = true;
      tunnelWallMap.needsUpdate = true;
      tunnelNormalMap.needsUpdate = true;
      carbonMap.needsUpdate = true;
      carbonNormalMap.needsUpdate = true;
      tireNormalMap.needsUpdate = true;
      towerMap.needsUpdate = true;
      towerEmissiveMap.needsUpdate = true;
      stainedGlassMap.needsUpdate = true;
      digitalGridMap.needsUpdate = true;
      matrixColumnMap.needsUpdate = true;
      techSignMap.needsUpdate = true;
      beamGlowMap.needsUpdate = true;
      mistMap.needsUpdate = true;
      sprayMap.needsUpdate = true;
      contactShadowMap.needsUpdate = true;
    },
    dispose: () => {
      asphaltMap.dispose();
      asphaltRoughnessMap.dispose();
      asphaltNormalMap.dispose();
      concreteNormalMap.dispose();
      tunnelWallMap.dispose();
      tunnelNormalMap.dispose();
      carbonMap.dispose();
      carbonNormalMap.dispose();
      tireNormalMap.dispose();
      towerMap.dispose();
      towerEmissiveMap.dispose();
      stainedGlassMap.dispose();
      digitalGridMap.dispose();
      matrixColumnMap.dispose();
      techSignMap.dispose();
      beamGlowMap.dispose();
      mistMap.dispose();
      sprayMap.dispose();
      contactShadowMap.dispose();
    },
  };
}
