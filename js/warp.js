import * as THREE from 'three';
import { warpVertex, warpFragment } from './shaders/warp.js';

export const WARP_DEPTH = 420;

// A tube of stars around the view axis, drawn as glowing streaks.
// Used by the intro and the cinematic film.
export function createWarpField(renderer, count = window.innerWidth < 760 ? 1500 : 2400) {
  const base = new THREE.InstancedBufferGeometry();
  base.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, -1, 1, 0, 1, 1, 0], 3));
  base.setIndex([0, 2, 1, 1, 2, 3]);

  const lanes = new Float32Array(count * 2);
  const offsets = new Float32Array(count);
  const shades = new Float32Array(count);
  const tints = new Float32Array(count * 3);
  // mostly white and blue, with some warm ones mixed in
  const palette = ['#ffffff', '#ffffff', '#cfdcff', '#9dbbff', '#7d9dff', '#b9a8ff', '#ffd9a8', '#ffb98a'].map((c) => new THREE.Color(c));

  for (let i = 0; i < count; i++) {
    // keep a clear space in the middle so nothing flies straight into the lens
    const radius = 3 + Math.pow(Math.random(), 0.8) * 60;
    const angle = Math.random() * Math.PI * 2;
    lanes.set([Math.cos(angle) * radius, Math.sin(angle) * radius], i * 2);
    offsets[i] = Math.random();
    shades[i] = 0.6 + Math.pow(Math.random(), 2) * 1.4;
    const tint = palette[Math.floor(Math.random() * palette.length)];
    tints.set([tint.r, tint.g, tint.b], i * 3);
  }

  base.setAttribute('lane', new THREE.InstancedBufferAttribute(lanes, 2));
  base.setAttribute('offset', new THREE.InstancedBufferAttribute(offsets, 1));
  base.setAttribute('shade', new THREE.InstancedBufferAttribute(shades, 1));
  base.setAttribute('tint', new THREE.InstancedBufferAttribute(tints, 3));
  base.instanceCount = count;

  const uniforms = {
    travel: { value: 0 },
    stretch: { value: 0 },
    collapse: { value: 0 },
    depth: { value: WARP_DEPTH },
    width: { value: 2.6 * renderer.getPixelRatio() },
    resolution: { value: renderer.getDrawingBufferSize(new THREE.Vector2()) },
    opacity: { value: 1 },
  };

  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: warpVertex,
    fragmentShader: warpFragment,
    // built in screen space, so which way the triangles face depends on the direction of the line
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
  material.name = 'warp';

  const mesh = new THREE.Mesh(base, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 10;
  mesh.visible = false;

  return {
    mesh,
    // travel: distance flown, stretch: streak length, collapse: 0..1 pulls every streak into the middle
    set({ travel, stretch, collapse = 0, opacity = 1 }) {
      uniforms.travel.value = travel;
      uniforms.stretch.value = stretch;
      uniforms.collapse.value = collapse;
      uniforms.opacity.value = opacity;
    },
    resize() {
      renderer.getDrawingBufferSize(uniforms.resolution.value);
    },
  };
}
