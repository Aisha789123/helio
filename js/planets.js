import * as THREE from 'three';
import { planets as planetData, sceneRadius } from './data/planets.js';
import { loadTexture } from './textures.js';
import { heliocentricPosition, toScene, earthRotation, planetRotation, moonDirection } from './orbits.js';

const DEG = Math.PI / 180;
const OBLIQUITY_J2000 = 23.4393 * DEG;
const MAX_SPIN = Math.PI * 0.6; // radians per second, so fast-forward doesn't strobe
const MOON_DISTANCE = 2.6;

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
    cloudDrift += delta * 0.004;
    earth.clouds.rotation.y = earth.spin + cloudDrift;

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

  let material;
  if (data.id === 'earth') {
    material = createEarthMaterial();
  } else {
    material = new THREE.MeshStandardMaterial({
      map: loadTexture(data.texture, fallbackLook[data.id]),
      roughness: 1,
      metalness: 0,
    });
  }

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

  if (data.id === 'earth') addEarthLayers(planet);
  if (data.id === 'saturn') addRings(planet, 1.22, 2.3, loadTexture('2k_saturn_ring_alpha.png', { base: '#d8c6a0', ring: true }), 0.95, '#ffe8c8', 2.1);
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

// Earth gets its own shader so city lights only show on the night side
function createEarthMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      dayMap: { value: loadTexture('2k_earth_daymap.jpg', fallbackLook.earth) },
      nightMap: { value: loadTexture('2k_earth_nightmap.jpg', { base: '#000000', accent: '#ffcc77', noise: 0.2 }) },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vWorldPos;
      void main() {
        vUv = uv;
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldPos = worldPos.xyz;
        vNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D dayMap;
      uniform sampler2D nightMap;
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vWorldPos;
      void main() {
        vec3 toSun = normalize(-vWorldPos);
        vec3 toCamera = normalize(cameraPosition - vWorldPos);
        vec3 n = normalize(vNormal);
        float light = dot(n, toSun);

        vec3 day = texture2D(dayMap, vUv).rgb;
        vec3 night = texture2D(nightMap, vUv).rgb;

        // a little sun glint on the oceans (they are the blue, dark parts)
        float water = smoothstep(0.05, 0.0, day.r - day.b * 0.6);
        vec3 halfway = normalize(toSun + toCamera);
        float glint = pow(max(dot(n, halfway), 0.0), 70.0) * water * 0.18;

        vec3 color = day * max(light, 0.0) * 1.05 + glint * max(light, 0.0);
        float dark = 1.0 - smoothstep(-0.12, 0.18, light);
        color += night * vec3(1.0, 0.82, 0.6) * dark * 1.3;
        color += day * 0.012;

        gl_FragColor = vec4(color, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

function addEarthLayers(planet) {
  const r = planet.radius;

  const clouds = new THREE.Mesh(
    new THREE.SphereGeometry(r * 1.012, 48, 24),
    new THREE.MeshStandardMaterial({
      alphaMap: loadTexture('2k_earth_clouds.jpg', { base: '#000000', accent: '#ffffff', noise: 1 }, { color: false }),
      color: '#ffffff',
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      roughness: 1,
      metalness: 0,
    })
  );
  planet.tilt.add(clouds);
  planet.clouds = clouds;

  // Thin blue rim, brighter on the day side
  const atmosphere = new THREE.Mesh(
    new THREE.SphereGeometry(r * 1.03, 48, 24),
    new THREE.ShaderMaterial({
      vertexShader: /* glsl */ `
        varying vec3 vNormal;
        varying vec3 vWorldPos;
        void main() {
          vec4 worldPos = modelMatrix * vec4(position, 1.0);
          vWorldPos = worldPos.xyz;
          vNormal = normalize(mat3(modelMatrix) * normal);
          gl_Position = projectionMatrix * viewMatrix * worldPos;
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vNormal;
        varying vec3 vWorldPos;
        void main() {
          vec3 n = normalize(vNormal);
          vec3 toCamera = normalize(cameraPosition - vWorldPos);
          vec3 toSun = normalize(-vWorldPos);
          float rim = pow(1.0 - abs(dot(n, toCamera)), 3.5);
          float lit = smoothstep(-0.35, 0.5, dot(n, toSun));
          gl_FragColor = vec4(vec3(0.38, 0.64, 1.0) * rim * lit * 1.1, 1.0);
        }
      `,
      blending: THREE.AdditiveBlending,
      transparent: true,
      depthWrite: false,
      side: THREE.FrontSide,
    })
  );
  planet.group.add(atmosphere);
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
      planetPos: { value: planet.group.position }, // same vector, so it follows the planet
      planetRadius: { value: planet.radius },
      opacity: { value: opacity },
      tint: { value: new THREE.Color(tint).multiplyScalar(brightness) },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vWorldPos;
      void main() {
        vUv = uv;
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldPos = worldPos.xyz;
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D map;
      uniform vec3 planetPos;
      uniform float planetRadius;
      uniform float opacity;
      uniform vec3 tint;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      void main() {
        vec4 tex = texture2D(map, vUv);
        vec3 toSun = normalize(-vWorldPos);
        vec3 toPlanet = planetPos - vWorldPos;
        float along = dot(toPlanet, toSun);
        float miss = length(toPlanet - toSun * along);
        float shadow = along > 0.0 ? smoothstep(planetRadius * 0.9, planetRadius * 1.02, miss) : 1.0;
        vec3 color = tex.rgb * tint * (0.12 + 0.88 * shadow);
        gl_FragColor = vec4(color, tex.a * opacity);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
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
    new THREE.MeshStandardMaterial({
      map: loadTexture('2k_moon.jpg', { base: '#8a8580', accent: '#b0aca6', noise: 1 }),
      roughness: 1,
      metalness: 0,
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
