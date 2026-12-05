import * as THREE from 'three';
import { planets as planetData, sceneRadius } from './data/planets.js';
import { loadTexture } from './textures.js';
import { heliocentricPosition, toScene, earthRotation, planetRotation, moonDirection } from './orbits.js';
import { planetVertex, planetFragment, atmosphereVertex, atmosphereFragment, ringVertex, ringFragment } from './shaders/planet.js';

const DEG = Math.PI / 180;
const OBLIQUITY_J2000 = 23.4393 * DEG;
const MAX_SPIN = Math.PI * 0.6; // radians per second, so fast-forward doesn't strobe
const MOON_DISTANCE = 3.8;

// The Sun sits at the centre of the system group. Shared by every planet shader.
export const sunPosition = { value: new THREE.Vector3(0, 0, 0) };

// Atmosphere look per planet: colour, how strong the rim on the disc is,
// how strong the haze around it is, and how far the haze reaches (in planet radii)
const atmospheres = {
  mercury: { color: '#b8b0a8', rim: 0.08, haze: 0, reach: 1 },
  venus: { color: '#f5dca5', rim: 0.6, haze: 0.55, reach: 1.06 },
  earth: { color: '#4f95ff', rim: 0.95, haze: 0.9, reach: 1.07 },
  mars: { color: '#e8915f', rim: 0.35, haze: 0.32, reach: 1.04 },
  jupiter: { color: '#f0cf9e', rim: 0.35, haze: 0.38, reach: 1.035 },
  saturn: { color: '#f2deae', rim: 0.35, haze: 0.34, reach: 1.035 },
  uranus: { color: '#86ecf2', rim: 0.65, haze: 0.6, reach: 1.05 },
  neptune: { color: '#4f83ff', rim: 0.7, haze: 0.65, reach: 1.05 },
};

// Rough colours for generated textures, only used if an image fails to load
const fallbackLook = {
  mercury: { base: '#8c8279', accent: '#b5aca3', noise: 1 },
  venus: { base: '#d9b77e', accent: '#f0dcb0', bands: 10, noise: 0.1 },
  earth: { base: '#2c5a8f', accent: '#4f7d3a', noise: 0.8 },
  mars: { base: '#b45a34', accent: '#d98a5a', noise: 0.9 },
  jupiter: { base: '#cfa77f', accent: '#8f6a4c', bands: 26 },
  saturn: { base: '#e0cb98', accent: '#b89c6a', bands: 20 },
  uranus: { base: '#9fd3da', accent: '#b9e3e8', bands: 4, noise: 0 },
  neptune: { base: '#4a6bd0', accent: '#3a55a8', bands: 8, noise: 0 },
};

export function createPlanets(scene) {
  const list = planetData.map((data) => createPlanet(data));
  for (const planet of list) scene.add(planet.group);

  const earth = list.find((p) => p.data.id === 'earth');
  const moon = createMoon();
  scene.add(moon.group);

  const moonOffset = new THREE.Vector3();
  let cloudDrift = 0;

  // Put everything where it belongs on `date`.
  // rate = simulated seconds per real second, delta = real seconds since last frame.
  function update(date, rate, delta) {
    for (const planet of list) {
      const position = heliocentricPosition(planet.data, date);
      toScene(position, planet.group.position);
      planet.progress = position.progress;

      const angle = planet.data.id === 'earth' ? earthRotation(date) : planetRotation(planet.data, date);
      const spinRate = (Math.PI * 2 * rate) / (planet.data.rotationHours * 3600);
      spinPlanet(planet, angle, spinRate, delta);
    }

    // clouds drift slowly on their own, in real time so fast-forward doesn't blur them
    cloudDrift += delta * 0.0006;
    earth.body.material.uniforms.cloudOffset.value = cloudDrift % 1;

    moonDirection(date, moonOffset).multiplyScalar(MOON_DISTANCE);
    moon.group.position.copy(earth.group.position).add(moonOffset);
    moon.group.lookAt(earth.group.position);
  }

  return { list, earth, moon, update, byId: (id) => list.find((p) => p.data.id === id) };
}

function createPlanet(data) {
  const radius = sceneRadius[data.id];

  // group: moves along the orbit
  // tilt:  points the axis at the planet's real north pole
  // body:  spins around that axis
  const group = new THREE.Group();
  group.name = data.id;
  const tilt = new THREE.Group();
  tilt.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), poleDirection(data.pole));
  group.add(tilt);

  const segments = radius > 2 ? 64 : 48;
  const geometry = new THREE.SphereGeometry(radius, segments, segments / 2);

  const material = createPlanetMaterial(data);

  const body = new THREE.Mesh(geometry, material);
  body.name = data.id;
  tilt.add(body);

  const planet = {
    data,
    radius,
    group,
    tilt,
    body,
    spin: 0,
    extras: [],
  };

  if (atmospheres[data.id].haze > 0) addAtmosphere(planet, atmospheres[data.id]);
  if (data.id === 'saturn') addRings(planet, 1.22, 2.3, loadTexture('2k_saturn_ring_alpha.png', { base: '#d8c6a0', ring: true }), 0.85, '#fff0d8', 1.35);
  if (data.id === 'uranus') addRings(planet, 1.62, 2.02, makeUranusRingTexture(), 0.5, '#ffffff', 1);

  return planet;
}

// Turns the IAU pole (right ascension / declination) into a direction in
// scene space. The scene uses ecliptic coordinates with y pointing up.
function poleDirection([ra, dec]) {
  const a = ra * DEG;
  const d = dec * DEG;
  const x = Math.cos(d) * Math.cos(a);
  const y = Math.cos(d) * Math.sin(a);
  const z = Math.sin(d);
  // equatorial -> ecliptic
  const ey = y * Math.cos(OBLIQUITY_J2000) + z * Math.sin(OBLIQUITY_J2000);
  const ez = -y * Math.sin(OBLIQUITY_J2000) + z * Math.cos(OBLIQUITY_J2000);
  return new THREE.Vector3(x, ez, -ey).normalize();
}

function createPlanetMaterial(data) {
  const look = atmospheres[data.id];
  const uniforms = {
    map: { value: loadTexture(data.texture, fallbackLook[data.id]) },
    sunPosition,
    atmosphereColor: { value: new THREE.Color(look.color) },
    rimStrength: { value: look.rim },
    fill: { value: 0.035 },
  };
  const defines = {};

  // Earth also gets city lights on the night side and its clouds
  if (data.id === 'earth') {
    defines.EARTH = '';
    const clouds = loadTexture('2k_earth_clouds.jpg', { base: '#000000', accent: '#ffffff', noise: 1 }, { color: false });
    clouds.wrapS = THREE.RepeatWrapping;
    Object.assign(uniforms, {
      nightMap: { value: loadTexture('2k_earth_nightmap.jpg', { base: '#000000', accent: '#ffcc77', noise: 0.2 }) },
      cloudMap: { value: clouds },
      cloudOffset: { value: 0 },
    });
  }

  return new THREE.ShaderMaterial({ uniforms, defines, vertexShader: planetVertex, fragmentShader: planetFragment });
}

// Soft haze around the planet, drawn on the back of a slightly bigger sphere
function addAtmosphere(planet, look) {
  const shellRadius = planet.radius * look.reach;
  const atmosphere = new THREE.Mesh(
    new THREE.SphereGeometry(shellRadius, 64, 32),
    new THREE.ShaderMaterial({
      uniforms: {
        sunPosition,
        atmosphereColor: { value: new THREE.Color(look.color) },
        planetRadius: { value: planet.radius },
        shellRadius: { value: shellRadius },
        strength: { value: look.haze },
      },
      vertexShader: atmosphereVertex,
      fragmentShader: atmosphereFragment,
      side: THREE.BackSide,
      blending: THREE.AdditiveBlending,
      transparent: true,
      depthWrite: false,
    })
  );
  planet.group.add(atmosphere);
  planet.atmosphere = atmosphere;
}

// Ring with a soft shadow where the planet blocks the sun
function addRings(planet, innerScale, outerScale, texture, opacity, tint, brightness) {
  const inner = planet.radius * innerScale;
  const outer = planet.radius * outerScale;
  const geometry = new THREE.RingGeometry(inner, outer, 160, 1);

  // RingGeometry maps UVs as a square. Remap so u runs from the inner edge to the outer edge.
  const pos = geometry.attributes.position;
  const uv = geometry.attributes.uv;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    uv.setXY(i, (v.length() - inner) / (outer - inner), 0.5);
  }

  const material = new THREE.ShaderMaterial({
    uniforms: {
      map: { value: texture },
      sunPosition,
      planetPos: { value: planet.group.position }, // same vector, so it follows the planet
      planetRadius: { value: planet.radius },
      opacity: { value: opacity },
      tint: { value: new THREE.Color(tint).multiplyScalar(brightness) },
    },
    vertexShader: ringVertex,
    fragmentShader: ringFragment,
    transparent: true,
    side: THREE.DoubleSide,
    depthWrite: false,
  });

  const ring = new THREE.Mesh(geometry, material);
  ring.rotation.x = -Math.PI / 2; // lay it flat in the equator plane
  planet.tilt.add(ring);
  planet.ring = ring;
}

// Uranus' rings are dark and narrow, so a few thin lines on a canvas is enough
function makeUranusRingTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 8;
  const ctx = canvas.getContext('2d');
  const lines = [[0.04, 0.25], [0.12, 0.2], [0.2, 0.25], [0.33, 0.3], [0.42, 0.3], [0.5, 0.25], [0.62, 0.35], [0.75, 0.3], [0.97, 0.9]];
  for (const [at, alpha] of lines) {
    ctx.fillStyle = `rgba(200, 215, 220, ${alpha})`;
    ctx.fillRect(Math.round(at * 500), 0, at > 0.9 ? 6 : 2, 8);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function createMoon() {
  const radius = sceneRadius.moon;
  const group = new THREE.Group();
  const body = new THREE.Mesh(
    new THREE.SphereGeometry(radius, 32, 16),
    new THREE.ShaderMaterial({
      uniforms: {
        map: { value: loadTexture('2k_moon.jpg', { base: '#8a8580', accent: '#b0aca6', noise: 1 }) },
        sunPosition,
        atmosphereColor: { value: new THREE.Color('#ffffff') },
        rimStrength: { value: 0 },
        fill: { value: 0.035 },
      },
      vertexShader: planetVertex,
      fragmentShader: planetFragment,
    })
  );
  // the texture's near side is at +x, lookAt() points +z, so turn it a quarter
  body.rotation.y = -Math.PI / 2;
  group.add(body);
  return { group, body, radius };
}

// Spin a planet. targetAngle comes from the date and rate is how fast it
// turns on screen (radians per second). When time runs fast the speed is
// capped, and once it slows down again the planet eases back to the true angle.
function spinPlanet(planet, targetAngle, rate, delta) {
  if (planet.spinReady !== true) {
    planet.spin = targetAngle;
    planet.spinReady = true;
  } else if (Math.abs(rate) > MAX_SPIN) {
    planet.spin += Math.sign(rate) * MAX_SPIN * delta;
  } else {
    const diff = Math.atan2(Math.sin(targetAngle - planet.spin), Math.cos(targetAngle - planet.spin));
    planet.spin += diff * Math.min(1, delta * 4);
  }
  planet.body.rotation.y = planet.spin;
}
