import * as THREE from 'three';
import { orbitPath, toScene } from './orbits.js';
import { trailVertex, trailFragment } from './shaders/trail.js';

const BASE = 0.07; // the faint full orbit
const TRAIL = 0.95; // brightness right behind the planet

// One glowing trail per planet, in the planet's own colour
export function createOrbitLines(scene, planets, date, renderer) {
  const lines = new Map();
  const resolution = { value: renderer.getDrawingBufferSize(new THREE.Vector2()) };
  const width = { value: 1.8 * renderer.getPixelRatio() };

  for (const planet of planets) {
    const geometry = makeRibbon(orbitPath(planet.data, date));
    const material = new THREE.ShaderMaterial({
      uniforms: {
        resolution,
        width,
        color: { value: new THREE.Color(planet.data.color).offsetHSL(0, 0.1, 0.06) },
        head: { value: 0 },
        base: { value: BASE },
        trail: { value: TRAIL },
        trailLength: { value: 0.42 },
        fade: { value: 1 },
      },
      vertexShader: trailVertex,
      fragmentShader: trailFragment,
      // built in screen space, so which way the triangles face depends on the direction of the line
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      transparent: true,
      depthWrite: false,
    });

    const line = new THREE.Mesh(geometry, material);
    line.frustumCulled = false;
    scene.add(line);
    lines.set(planet.data.id, { line, material, fadeIn: 1 });
  }

  let shown = 1;

  function applyFade() {
    for (const entry of lines.values()) {
      entry.material.uniforms.fade.value = entry.fadeIn * shown;
      entry.line.visible = entry.fadeIn * shown > 0.005;
    }
  }

  return {
    lines,
    // Fade all trails in or out (they're hidden in close-ups)
    setShown(target, delta) {
      shown += (target - shown) * Math.min(1, delta * 3);
      applyFade();
    },
    // progress: where each planet is along its orbit (0..1)
    setProgress(id, value) {
      lines.get(id).material.uniforms.head.value = value;
    },
    setFadeAll(value) {
      for (const entry of lines.values()) entry.fadeIn = value;
      applyFade();
    },
    // Brighten one orbit and dim the rest, or reset with null
    highlight(id) {
      for (const [key, entry] of lines) {
        entry.material.uniforms.base.value = id === null ? BASE : key === id ? 0.12 : 0.025;
      }
    },
    resize() {
      renderer.getDrawingBufferSize(resolution.value);
    },
  };
}

// Two vertices per orbit point, one on each side of the line. Each vertex also
// knows the next point along the orbit, so the shader can work out which way is "across".
function makeRibbon(points) {
  const count = points.length;
  const positions = new Float32Array(count * 2 * 3);
  const neighbors = new Float32Array(count * 2 * 3);
  const progress = new Float32Array(count * 2);
  const sides = new Float32Array(count * 2);
  const scene = points.map((p) => toScene(p));

  for (let i = 0; i < count; i++) {
    // the orbit is closed: the last point is the first one again, so look one further on
    const next = scene[i + 1] ?? scene[1];
    for (let s = 0; s < 2; s++) {
      const k = i * 2 + s;
      positions.set([scene[i].x, scene[i].y, scene[i].z], k * 3);
      neighbors.set([next.x, next.y, next.z], k * 3);
      progress[k] = points[i].progress;
      sides[k] = s ? 1 : -1;
    }
  }

  const index = [];
  for (let i = 0; i < count - 1; i++) {
    const a = i * 2;
    index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('neighbor', new THREE.BufferAttribute(neighbors, 3));
  geometry.setAttribute('progress', new THREE.BufferAttribute(progress, 1));
  geometry.setAttribute('side', new THREE.BufferAttribute(sides, 1));
  geometry.setIndex(index);
  return geometry;
}
