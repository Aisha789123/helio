import * as THREE from 'three';
import { toScene, julianDate } from './orbits.js';

const DEG = Math.PI / 180;

// Main belt between Mars (aphelion 1.67 AU) and Jupiter (perihelion 4.95 AU),
// roughly 2.1 to 3.3 AU. The gaps between bands are the Kirkwood gaps, where
// Jupiter's pull keeps the belt empty. Each band turns at its own speed, so inner
// rocks move faster than outer ones without updating every rock each frame.
const BANDS = [
  { from: 2.12, to: 2.48 },
  { from: 2.52, to: 2.8 },
  { from: 2.84, to: 2.94 },
  { from: 2.98, to: 3.28 },
];
const BELT_WIDTH = BANDS.reduce((sum, band) => sum + band.to - band.from, 0);

const ROCK_COLORS = ['#8f8780', '#7d746c', '#a39a90', '#8a7a6a', '#6f6a66', '#9b8b78'];

export function createAsteroidBelt(scene, { count = 8000 } = {}) {
  const group = new THREE.Group();
  const geometry = makeRockGeometry();
  const material = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    roughness: 0.95,
    metalness: 0,
    transparent: true,
  });

  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  const point = { x: 0, y: 0, z: 0 };

  const bands = BANDS.map((band) => {
    const width = band.to - band.from;
    const share = Math.round((count * width) / BELT_WIDTH);
    const mesh = new THREE.InstancedMesh(geometry, material, share);

    for (let i = 0; i < share; i++) {
      randomBeltPoint(band, point);
      toScene(point, dummy.position);
      dummy.rotation.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
      // mostly small pebbles, now and then a bigger rock
      const size = 0.028 + Math.pow(Math.random(), 6) * 0.13;
      dummy.scale.set(size, size * (0.65 + Math.random() * 0.35), size * (0.75 + Math.random() * 0.25));
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      color.set(ROCK_COLORS[Math.floor(Math.random() * ROCK_COLORS.length)]).multiplyScalar(0.85 + Math.random() * 0.3);
      mesh.setColorAt(i, color);
    }

    group.add(mesh);
    const meanAu = (band.from + band.to) / 2;
    // degrees per day, from Kepler's third law
    return { object: mesh, rate: 360 / (365.25 * Math.pow(meanAu, 1.5)) };
  });

  // Fine dust in the same region. From far away this is what makes the belt read as a soft ring.
  const dust = makeDust(Math.round(count * 0.9));
  group.add(dust.points);
  bands.push({ object: dust.points, rate: 360 / (365.25 * Math.pow(2.7, 1.5)) });

  scene.add(group);

  let opacity = 1;

  return {
    group,
    // ease towards a target opacity, used to hide the belt in most close-ups
    fadeTo(target, delta) {
      this.setOpacity(opacity + (target - opacity) * Math.min(1, delta * 3));
    },
    setOpacity(value) {
      opacity = value;
      material.opacity = value;
      dust.material.opacity = value * 0.55;
      group.visible = value > 0.001;
    },
    update(date) {
      const days = julianDate(date) - 2451545.0;
      for (const band of bands) {
        band.object.rotation.y = ((band.rate * days) % 360) * DEG;
      }
    },
  };
}

// A random spot in the belt, in AU. The belt is kept thin: a few percent of its radius.
function randomBeltPoint(band, point) {
  const au = band.from + Math.random() * (band.to - band.from);
  const angle = Math.random() * Math.PI * 2;
  const height = (Math.random() + Math.random() + Math.random() - 1.5) * 0.045 * au;
  point.x = au * Math.cos(angle);
  point.y = au * Math.sin(angle);
  point.z = height;
  return point;
}

// A lumpy sphere: an icosahedron with its surface pushed in and out a little,
// then smooth-shaded so it looks like a worn rock instead of a low-poly gem.
function makeRockGeometry() {
  const geometry = mergeCloseVertices(new THREE.IcosahedronGeometry(1, 1));
  const position = geometry.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    v.fromBufferAttribute(position, i);
    const bump = 1 + 0.18 * Math.sin(v.x * 3.1 + v.y * 1.7) * Math.cos(v.z * 2.3 - v.x) + 0.08 * Math.sin(v.y * 7.0 + v.z * 5.0);
    v.multiplyScalar(bump);
    position.setXYZ(i, v.x, v.y, v.z);
  }
  geometry.computeVertexNormals();
  return geometry;
}

// IcosahedronGeometry isn't indexed, so each face has its own copy of every corner.
// Join copies that sit in the same place, so normals get averaged and shading is smooth.
function mergeCloseVertices(geometry) {
  const position = geometry.attributes.position;
  const lookup = new Map();
  const vertices = [];
  const indices = [];
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i);
    const y = position.getY(i);
    const z = position.getZ(i);
    const key = `${x.toFixed(4)},${y.toFixed(4)},${z.toFixed(4)}`;
    let index = lookup.get(key);
    if (index === undefined) {
      index = vertices.length / 3;
      vertices.push(x, y, z);
      lookup.set(key, index);
    }
    indices.push(index);
  }
  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  merged.setIndex(indices);
  return merged;
}

function makeDust(count) {
  const positions = new Float32Array(count * 3);
  const v = new THREE.Vector3();
  const point = { x: 0, y: 0, z: 0 };
  for (let i = 0; i < count; i++) {
    const band = BANDS[Math.floor(Math.random() * BANDS.length)];
    randomBeltPoint(band, point);
    toScene(point, v);
    positions.set([v.x, v.y, v.z], i * 3);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));

  const material = new THREE.PointsMaterial({
    color: new THREE.Color('#b8a48e').multiplyScalar(0.35),
    size: 0.22,
    map: makeDotTexture(),
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  return { points: new THREE.Points(geometry, material), material };
}

function makeDotTexture() {
  const size = 32;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gradient.addColorStop(0, 'rgba(255,255,255,1)');
  gradient.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);
  return new THREE.CanvasTexture(canvas);
}
