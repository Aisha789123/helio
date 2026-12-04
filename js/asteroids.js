import * as THREE from 'three';
import { toScene, julianDate } from './orbits.js';

const DEG = Math.PI / 180;

// Main belt between Mars and Jupiter, roughly 2.1 to 3.3 AU.
// Split into a few rings so inner rocks can move faster than outer ones
// without updating thousands of matrices every frame.
const BANDS = [
  { from: 2.1, to: 2.45 },
  { from: 2.55, to: 2.79 },
  { from: 2.85, to: 2.93 },
  { from: 2.97, to: 3.3 },
];

export function createAsteroidBelt(scene, { count = 3000 } = {}) {
  const group = new THREE.Group();
  const geometry = new THREE.IcosahedronGeometry(1, 0);
  const material = new THREE.MeshStandardMaterial({
    color: '#9a9088',
    roughness: 1,
    metalness: 0,
    flatShading: true,
    transparent: true,
  });

  const dummy = new THREE.Object3D();
  const bands = BANDS.map((band) => {
    const width = band.to - band.from;
    const share = Math.round((count * width) / 1.04);
    const mesh = new THREE.InstancedMesh(geometry, material, share);

    for (let i = 0; i < share; i++) {
      const au = band.from + Math.random() * width;
      const angle = Math.random() * Math.PI * 2;
      // small random inclination so the belt has some thickness
      const tilt = (Math.random() - 0.5) * 0.18;
      const point = {
        x: au * Math.cos(angle),
        y: au * Math.sin(angle),
        z: au * Math.sin(tilt) * Math.sin(angle + Math.random() * 6),
      };
      toScene(point, dummy.position);
      dummy.rotation.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
      const size = 0.035 + Math.pow(Math.random(), 5) * 0.17;
      dummy.scale.set(size, size * (0.6 + Math.random() * 0.4), size * (0.7 + Math.random() * 0.3));
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }

    group.add(mesh);
    const meanAu = (band.from + band.to) / 2;
    // degrees per day, from Kepler's third law
    return { mesh, rate: 360 / (365.25 * Math.pow(meanAu, 1.5)) };
  });

  scene.add(group);

  return {
    group,
    setOpacity(value) {
      material.opacity = value;
      group.visible = value > 0.001;
    },
    update(date) {
      const days = julianDate(date) - 2451545.0;
      for (const band of bands) {
        band.mesh.rotation.y = ((band.rate * days) % 360) * DEG;
      }
    },
  };
}
