import * as THREE from 'three';
import { orbitPath, toScene } from './orbits.js';

// One thin line per planet. Each line is a little brighter just behind
// its planet, fading out along the orbit like a soft trail.
export function createOrbitLines(scene, planets, date) {
  const lines = new Map();

  for (const planet of planets) {
    const points = orbitPath(planet.data, date);
    const positions = new Float32Array(points.length * 3);
    const progress = new Float32Array(points.length);
    const v = new THREE.Vector3();

    points.forEach((p, i) => {
      toScene(p, v);
      positions.set([v.x, v.y, v.z], i * 3);
      progress[i] = p.progress;
    });

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('progress', new THREE.BufferAttribute(progress, 1));

    const material = new THREE.ShaderMaterial({
      uniforms: {
        color: { value: new THREE.Color('#F4EDE1') },
        head: { value: 0 },
        opacity: { value: 0.006 },
        trail: { value: 0.32 },
        fade: { value: 1 },
        shown: { value: 1 },
      },
      vertexShader: /* glsl */ `
        attribute float progress;
        varying float vProgress;
        void main() {
          vProgress = progress;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 color;
        uniform float head;
        uniform float opacity;
        uniform float trail;
        uniform float fade;
        uniform float shown;
        varying float vProgress;
        void main() {
          float behind = fract(head - vProgress);
          // bright right behind the planet, fading out over roughly a third of the orbit
          float glow = pow(1.0 - behind, 5.0) * trail;
          // cut the line right in front of the planet so the trail has a clean start
          float ahead = smoothstep(0.0, 0.004, 1.0 - behind);
          gl_FragColor = vec4(color, (opacity + glow) * ahead * fade * shown);
        }
      `,
      transparent: true,
      depthWrite: false,
    });

    const line = new THREE.Line(geometry, material);
    scene.add(line);
    lines.set(planet.data.id, { line, material, base: 0.006 });
  }

  let shown = 1;

  return {
    lines,
    // Fade all lines in or out (they're hidden in close-ups)
    setShown(target, delta) {
      shown += (target - shown) * Math.min(1, delta * 3);
      for (const entry of lines.values()) {
        entry.material.uniforms.shown.value = shown;
        entry.line.visible = shown > 0.01;
      }
    },
    // progress: where each planet is along its orbit (0..1)
    setProgress(id, value) {
      lines.get(id).material.uniforms.head.value = value;
    },
    setFadeAll(value) {
      for (const entry of lines.values()) entry.material.uniforms.fade.value = value;
    },
    // Brighten one orbit and dim the rest, or reset with null
    highlight(id) {
      for (const [key, entry] of lines) {
        const target = id === null ? entry.base : key === id ? 0.02 : 0.003;
        entry.material.uniforms.opacity.value = target;
      }
    },
  };
}
