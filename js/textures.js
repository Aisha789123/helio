import * as THREE from 'three';

const TEXTURE_PATH = 'assets/textures/';

export const loadingManager = new THREE.LoadingManager();
const loader = new THREE.TextureLoader(loadingManager);
const pending = [];

// For textures that haven't loaded yet when the site starts anyway
export function fillMissingTextures() {
  for (const { texture, file, useFallback } of pending) {
    if (texture.image) continue;
    console.error(`Texture ${TEXTURE_PATH + file} is taking too long, drawing a generated one for now`);
    useFallback();
  }
}

// Loads a texture. If the file is missing, draws a simple canvas
// texture instead so the scene still looks right.
export function loadTexture(file, fallback = {}, { color = true } = {}) {
  const texture = loader.load(TEXTURE_PATH + file, undefined, undefined, () => {
    console.error(`Could not load texture ${TEXTURE_PATH + file}, drawing a generated one instead`);
    useFallback();
  });

  function useFallback() {
    texture.image = makeFallbackCanvas(fallback);
    texture.needsUpdate = true;
  }
  // if the file is still on its way when the site starts, show the stand-in until it arrives
  pending.push({ texture, file, useFallback });
  if (color) texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

// Fallback options: { base, accent, bands, noise, ring }
function makeFallbackCanvas({ base = '#888888', accent = '#555555', bands = 0, noise = 0.25, ring = false }) {
  const width = 1024;
  const height = ring ? 64 : 512;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');

  if (ring) {
    // Saturn-style ring strip: brightness varies along x, transparent gaps
    for (let x = 0; x < width; x++) {
      const t = x / width;
      const gap = t > 0.62 && t < 0.67;
      const alpha = gap ? 0.05 : 0.35 + 0.5 * Math.abs(Math.sin(t * 40) * Math.sin(t * 7));
      ctx.fillStyle = base;
      ctx.globalAlpha = alpha;
      ctx.fillRect(x, 0, 1, height);
    }
  } else {
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, width, height);

    // horizontal bands for gas giants
    for (let i = 0; i < bands; i++) {
      ctx.globalAlpha = 0.12 + Math.random() * 0.25;
      ctx.fillStyle = i % 2 ? accent : base;
      const y = Math.random() * height;
      ctx.fillRect(0, y, width, 4 + Math.random() * height / bands);
    }

    // speckles for rocky surfaces
    const spots = Math.floor(4000 * noise);
    for (let i = 0; i < spots; i++) {
      ctx.globalAlpha = Math.random() * 0.15;
      ctx.fillStyle = Math.random() > 0.5 ? accent : '#000000';
      const r = Math.random() * 6;
      ctx.beginPath();
      ctx.arc(Math.random() * width, Math.random() * height, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  ctx.globalAlpha = 1;
  return canvas;
}
