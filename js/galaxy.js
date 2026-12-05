import * as THREE from 'three';
import { galaxyVertex, galaxyFragment } from './shaders/galaxy.js';
import { overviewPosition } from './camera.js';

// "Through the galaxy": the Sun moves forward through space and the planets
// circle it, so each one draws a spiral behind it.
//
// What's real: the order of the planets, which ones go round faster, and the
// tilt. The plane of the planets is tilted about 60 degrees to the Sun's path
// around the Milky Way, so the direction of travel is 30 degrees from the
// ecliptic's north pole. What isn't: the speed, and how much faster the inner
// planets go (real periods differ so much that Neptune would barely move).

const DIRECTION = new THREE.Vector3(Math.sin(THREE.MathUtils.degToRad(30)), Math.cos(THREE.MathUtils.degToRad(30)), 0);
const SPEED = 24; // scene units per second
const RAMP = 3; // seconds to get up to speed
const MAX_AGE = 16; // seconds of trail
const MERCURY_PERIOD = 3.2; // seconds per orbit in this view
const SUN = 8; // index of the Sun in the trail arrays

const ENTER_LENGTH = 3.2;
const EXIT_LENGTH = 2.6;

const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const clamp01 = (t) => Math.min(Math.max(t, 0), 1);

// Same as travelled() in the shader: distance covered while easing up to speed
function travelled(t) {
  t = Math.max(t, 0);
  return t < RAMP ? (t * t) / (2 * RAMP) : t - RAMP * 0.5;
}

export function createGalaxyView({ world, rig, planets, reducedMotion = false, onExited }) {
  const camera = world.camera;
  const small = window.innerWidth < 760;
  const trails = createTrails(planets.list, small ? 1200 : 2200);
  world.system.add(trails.points);

  let mode = null; // null, 'in' or 'out'
  let time = 0;
  let blend = 0; // 0 = planets at their real spots, 1 = on their galaxy paths
  let transition = null;

  const pose = { position: new THREE.Vector3(), target: new THREE.Vector3(), up: new THREE.Vector3() };
  const goal = { position: new THREE.Vector3(), target: new THREE.Vector3(), up: new THREE.Vector3() };

  // two directions at right angles to the path, for the camera to circle around it
  const sideA = new THREE.Vector3().crossVectors(DIRECTION, new THREE.Vector3(0, 0, 1)).normalize();
  const sideB = new THREE.Vector3().crossVectors(DIRECTION, sideA).normalize();

  function galaxyPose(t, out) {
    const portrait = camera.aspect < 1;
    const vHalf = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
    const hHalf = vHalf * camera.aspect;
    // the spiral is long along the path and narrower across it
    const along = 215;
    const across = 125;
    const distance = 1.05 * (portrait ? Math.max(across / hHalf, along / vHalf) : Math.max(along / hHalf, across / vHalf));

    const turn = 0.9 + t * (reducedMotion ? 0.015 : 0.045);
    const lift = 0.3 + 0.08 * Math.sin(t * 0.13);
    out.target.copy(DIRECTION).multiplyScalar(-130);
    out.position
      .copy(sideA)
      .multiplyScalar(Math.cos(turn))
      .addScaledVector(sideB, Math.sin(turn))
      .multiplyScalar(Math.cos(lift))
      .addScaledVector(DIRECTION, Math.sin(lift))
      .multiplyScalar(distance * (1 + 0.04 * Math.sin(t * 0.2)))
      .add(out.target);

    // Turn the camera so the path runs up the screen on phones, and
    // left to right (rising a little) on wide screens
    const view = out.target.clone().sub(out.position).normalize();
    const onScreen = DIRECTION.clone().addScaledVector(view, -DIRECTION.dot(view)).normalize();
    const angle = portrait ? 80 : 18;
    out.up.copy(onScreen).applyAxisAngle(view, THREE.MathUtils.degToRad(angle - 90));
    return out;
  }

  function homePose(out) {
    overviewPosition(camera, out.position);
    out.target.set(0, 0, 0);
    out.up.set(0, 1, 0);
    return out;
  }

  // Moves round the Sun rather than straight through it
  const dirA = new THREE.Vector3();
  const dirB = new THREE.Vector3();
  const turnAll = new THREE.Quaternion();
  const turnPart = new THREE.Quaternion();
  function blendPose(a, b, k, out) {
    const ra = a.position.length();
    const rb = b.position.length();
    dirA.copy(a.position).normalize();
    dirB.copy(b.position).normalize();
    turnAll.setFromUnitVectors(dirA, dirB);
    turnPart.identity().slerp(turnAll, k);
    out.position.copy(dirA).applyQuaternion(turnPart).multiplyScalar(THREE.MathUtils.lerp(ra, rb, k));
    out.target.lerpVectors(a.target, b.target, k);
    out.up.lerpVectors(a.up, b.up, k).normalize();
    return out;
  }

  const lookTarget = new THREE.Vector3();
  function applyPose(p) {
    camera.up.copy(p.up);
    camera.position.copy(p.position);
    camera.lookAt(p.target);
    lookTarget.copy(p.target);
  }

  function startTransition(length) {
    // coming from the overview the controls know where we look, otherwise we do
    const target = mode === 'out' ? lookTarget : rig.controls.target;
    transition = {
      from: {
        position: camera.position.clone(),
        target: target.clone(),
        up: camera.up.clone(),
      },
      length: reducedMotion ? Math.min(length, 0.8) : length,
      elapsed: 0,
    };
  }

  const real = new THREE.Vector3();
  const moonOffset = new THREE.Vector3();

  function placePlanets() {
    const angleAt = travelled(time);
    let earthReal = null;
    planets.list.forEach((planet, i) => {
      const position = planet.group.position;
      real.copy(position);
      if (planet === planets.earth) earthReal = real.clone();
      const angle = trails.startAngle[i] + trails.turnRate[i] * angleAt;
      position.set(Math.cos(angle), 0, -Math.sin(angle)).multiplyScalar(trails.radius[i]);
      position.lerpVectors(real, position, blend);
    });
    // keep the Moon next to the Earth
    moonOffset.copy(planets.moon.group.position).sub(earthReal);
    planets.moon.group.position.copy(planets.earth.group.position).add(moonOffset);
  }

  return {
    get active() {
      return mode !== null;
    },
    get leaving() {
      return mode === 'out';
    },

    enter() {
      if (mode === 'in') return;
      // start every planet from where it really is today
      planets.list.forEach((planet, i) => {
        const p = planet.group.position;
        trails.radius[i] = Math.hypot(p.x, p.z);
        trails.startAngle[i] = Math.atan2(-p.z, p.x);
        const period = MERCURY_PERIOD * Math.pow(planet.data.yearDays / 88, 0.4);
        trails.turnRate[i] = (Math.PI * 2) / period;
      });
      mode = 'in';
      time = 0;
      blend = 0;
      rig.controls.enabled = false;
      trails.points.visible = true;
      trails.uniforms.opacity.value = 1;
      startTransition(ENTER_LENGTH);
    },

    exit() {
      if (mode !== 'in') return;
      mode = 'out';
      startTransition(EXIT_LENGTH);
    },

  // Moves the planets from their real spots (just set for the current date)
  // towards their places on the spiral
    // Called every frame right after the planets are placed for the current date
    update(delta) {
      if (!mode) return;
      time += delta;
      trails.uniforms.time.value = time;
      trails.uniforms.pixelScale.value = window.innerHeight / 2 / Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);

      if (transition) transition.elapsed += delta;
      const k = transition ? clamp01(transition.elapsed / transition.length) : 1;
      blend = mode === 'in' ? easeInOut(clamp01(time / 1.6)) : 1 - easeInOut(k);
      placePlanets();

      if (mode === 'in') {
        galaxyPose(time, goal);
        applyPose(transition ? blendPose(transition.from, goal, easeInOut(k), pose) : goal);
        if (k === 1) transition = null;
      } else {
        trails.uniforms.opacity.value = 1 - clamp01(k * 1.6);
        homePose(goal);
        applyPose(blendPose(transition.from, goal, easeInOut(k), pose));
        if (k === 1) {
          transition = null;
          mode = null;
          blend = 0;
          trails.points.visible = false;
          camera.up.set(0, 1, 0);
          camera.lookAt(0, 0, 0);
          rig.controls.target.set(0, 0, 0);
          rig.controls.enabled = true;
          onExited?.();
        }
      }
    },
  };
}

// One set of points per planet plus one for the Sun. Each point is a moment
// in the past; the shader turns that into a place on the spiral.
function createTrails(planetList, perBody) {
  const bodies = planetList.length + 1;
  const count = perBody * bodies;
  const ages = new Float32Array(count);
  const owners = new Float32Array(count);
  const jitters = new Float32Array(count * 3);
  const sparkles = new Float32Array(count);
  const dir = new THREE.Vector3();

  for (let b = 0; b < bodies; b++) {
    const spread = b === SUN ? 2.2 : 1;
    for (let k = 0; k < perBody; k++) {
      const i = b * perBody + k;
      // spread evenly over the trail, with a little randomness so it doesn't look stepped
      ages[i] = ((k + Math.random()) / perBody) * MAX_AGE;
      owners[i] = b;
      dir.randomDirection().multiplyScalar(Math.random() * spread);
      jitters.set([dir.x, dir.y, dir.z], i * 3);
      sparkles[i] = Math.random();
    }
  }

  const geometry = new THREE.BufferGeometry();
  // positions are worked out in the shader; this only sets the vertex count
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  geometry.setAttribute('age', new THREE.BufferAttribute(ages, 1));
  geometry.setAttribute('body', new THREE.BufferAttribute(owners, 1));
  geometry.setAttribute('jitter', new THREE.BufferAttribute(jitters, 3));
  geometry.setAttribute('sparkle', new THREE.BufferAttribute(sparkles, 1));

  const colors = planetList.map((planet) => new THREE.Color(planet.data.color).offsetHSL(0, 0.12, 0.05).multiplyScalar(0.7));
  colors.push(new THREE.Color('#ffd9a8').multiplyScalar(0.95));
  const sizes = planetList.map(() => 0.9);
  sizes.push(2.2);

  const radius = new Array(bodies).fill(0);
  const startAngle = new Array(bodies).fill(0);
  const turnRate = new Array(bodies).fill(0);

  const uniforms = {
    time: { value: 0 },
    ramp: { value: RAMP },
    speed: { value: SPEED },
    maxAge: { value: MAX_AGE },
    spread: { value: 0.12 },
    direction: { value: DIRECTION },
    radius: { value: radius },
    startAngle: { value: startAngle },
    turnRate: { value: turnRate },
    colors: { value: colors },
    sizes: { value: sizes },
    pixelScale: { value: 1 },
    pixelRatio: { value: Math.min(window.devicePixelRatio, 2) },
    opacity: { value: 1 },
  };

  const points = new THREE.Points(
    geometry,
    new THREE.ShaderMaterial({
      uniforms,
      vertexShader: galaxyVertex,
      fragmentShader: galaxyFragment,
      blending: THREE.AdditiveBlending,
      transparent: true,
      depthWrite: false,
    })
  );
  points.frustumCulled = false;
  points.visible = false;

  return { points, uniforms, radius, startAngle, turnRate };
}
