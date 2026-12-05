import * as THREE from 'three';
import { julianDate } from './orbits.js';
import { beltVertex, beltFragment } from './shaders/asteroids.js';

// Main belt between Mars (aphelion 1.67 AU) and Jupiter (perihelion 4.95 AU),
// roughly 2.1 to 3.3 AU. The gaps between bands are the Kirkwood gaps, where
// Jupiter's pull keeps the belt empty.
const BANDS = [
  { from: 2.12, to: 2.48 },
  { from: 2.52, to: 2.8 },
  { from: 2.84, to: 2.94 },
  { from: 2.98, to: 3.28 },
];
const BELT_WIDTH = BANDS.reduce((sum, band) => sum + band.to - band.from, 0);

export function createAsteroidBelt(scene, { count = 12000 } = {}) {
  const orbits = new Float32Array(count * 3);
  const sizes = new Float32Array(count);
  const shades = new Float32Array(count);

  for (let i = 0; i < count; i++) {
    const band = pickBand();
    // denser in the middle of each band
    const mix = (Math.random() + Math.random()) / 2;
    const au = band.from + mix * (band.to - band.from);
    // thin: a few percent of the distance, more particles close to the middle plane
    const height = (Math.random() + Math.random() + Math.random() - 1.5) * 0.04 * au;
    orbits.set([au, Math.random() * Math.PI * 2, height], i * 3);
    // mostly fine dust, now and then a bigger grain
    sizes[i] = 0.12 + Math.pow(Math.random(), 5) * 0.4;
    shades[i] = 0.12 + Math.random() * 0.28;
  }

  const geometry = new THREE.BufferGeometry();
  // the shader works out the real position; this attribute only sets the vertex count
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  geometry.setAttribute('orbit', new THREE.BufferAttribute(orbits, 3));
  geometry.setAttribute('size', new THREE.BufferAttribute(sizes, 1));
  geometry.setAttribute('shade', new THREE.BufferAttribute(shades, 1));

  const uniforms = {
    days: { value: 0 },
    pixelScale: { value: 1 },
    pixelRatio: { value: Math.min(window.devicePixelRatio, 2) },
    color: { value: new THREE.Color('#c9b9a6') },
    opacity: { value: 1 },
  };

  const points = new THREE.Points(
    geometry,
    new THREE.ShaderMaterial({
      uniforms,
      vertexShader: beltVertex,
      fragmentShader: beltFragment,
      blending: THREE.AdditiveBlending,
      transparent: true,
      depthWrite: false,
    })
  );
  points.frustumCulled = false;
  scene.add(points);

  let opacity = 1;

  return {
    group: points,
    // ease towards a target opacity, used to hide the belt in most close-ups
    fadeTo(target, delta) {
      this.setOpacity(opacity + (target - opacity) * Math.min(1, delta * 3));
    },
    setOpacity(value) {
      opacity = value;
      uniforms.opacity.value = value;
      points.visible = value > 0.001;
    },
    update(date, camera) {
      uniforms.days.value = julianDate(date) - 2451545.0;
      // CSS pixels per scene unit at a distance of one unit
      uniforms.pixelScale.value = window.innerHeight / 2 / Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
    },
  };
}

function pickBand() {
  let pick = Math.random() * BELT_WIDTH;
  for (const band of BANDS) {
    pick -= band.to - band.from;
    if (pick <= 0) return band;
  }
  return BANDS[BANDS.length - 1];
}
