import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { sceneDistance } from './orbits.js';
import { sceneRadius } from './data/planets.js';

const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

// How far away the camera needs to be so a circle of `radius`
// fits on screen, on both narrow phones and wide desktops.
export function overviewDistance(camera, radius) {
  const vFov = THREE.MathUtils.degToRad(camera.fov);
  const hFov = 2 * Math.atan(Math.tan(vFov / 2) * camera.aspect);
  return radius / Math.tan(Math.min(vFov, hFov) / 2);
}

// Narrow screens get a wider lens so more of the system fits across
export function fovFor(aspect) {
  return aspect < 1 ? 56 : 40;
}

// The overview camera is placed per date: we try a ring of viewing angles and
// keep the one that gets closest while every planet, and the whole asteroid belt
// with Jupiter's orbit around it, stays on screen. Angles where a planet would sit
// in the Sun's glare are only used when nothing else fits.
const overview = { turn: 0.35, distance: 300 };
const GLARE = sceneRadius.sun * 2.2;

export function fitOverview(camera, planets) {
  const portrait = camera.aspect < 1;
  const elevation = THREE.MathUtils.degToRad(portrait ? 52 : 24);
  // the part of the screen planets may use, in -1..1 screen units (leaves room for the UI)
  const box = portrait ? { x: 0.86, top: 0.72, bottom: -0.5 } : { x: 0.9, top: 0.78, bottom: -0.78 };

  const test = camera.clone();
  test.clearViewOffset();
  const point = new THREE.Vector3();

  const jupiterOrbit = sceneDistance(5.2);
  const ring = [];
  for (let i = 0; i < 32; i++) {
    const angle = (i / 32) * Math.PI * 2;
    ring.push(new THREE.Vector3(Math.cos(angle) * jupiterOrbit, 0, Math.sin(angle) * jupiterOrbit));
  }
  const inside = (p, margin) => Math.abs(p.x) <= box.x - margin && p.y <= box.top - margin && p.y >= box.bottom + margin;

  const place = (turn, distance) => {
    test.position.setFromSphericalCoords(distance, Math.PI / 2 - elevation, turn);
    test.lookAt(0, 0, 0);
    test.updateMatrixWorld();
  };
  const fits = (turn, distance) => {
    place(turn, distance);
    for (const planet of planets) {
      if (!inside(point.copy(planet.group.position).project(test), 0.04)) return false;
    }
    return ring.every((p) => inside(point.copy(p).project(test), 0));
  };
  // true when a planet sits on or right next to the Sun from this spot
  const inGlare = (turn, distance) => {
    place(turn, distance);
    const toSun = test.position.clone().negate().normalize();
    return planets.some((planet) => {
      const dir = planet.group.position.clone().sub(test.position);
      const reach = Math.atan((GLARE + planet.radius) / test.position.length());
      return dir.dot(toSun) > 0 && dir.normalize().angleTo(toSun) < reach;
    });
  };

  let best = null;
  for (let i = 0; i < 48; i++) {
    const turn = (i / 48) * Math.PI * 2;
    // binary search for the closest distance that still fits
    let near = 60;
    let far = 1400;
    if (!fits(turn, far)) continue;
    for (let k = 0; k < 18; k++) {
      const middle = (near + far) / 2;
      if (fits(turn, middle)) far = middle;
      else near = middle;
    }
    const clear = !inGlare(turn, far);
    if (!best || (clear && !best.clear) || (clear === best.clear && far < best.distance)) best = { turn, distance: far, clear };
  }
  if (best) Object.assign(overview, { turn: best.turn, distance: best.distance, elevation });
  else overview.elevation = elevation;
}

// Where the camera sits when looking at the whole system
export function overviewPosition(camera, target = new THREE.Vector3()) {
  const elevation = overview.elevation ?? THREE.MathUtils.degToRad(24);
  return target.setFromSphericalCoords(overview.distance, Math.PI / 2 - elevation, overview.turn);
}

export function createCameraRig(camera, domElement, { reducedMotion = false } = {}) {
  const controls = new OrbitControls(camera, domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.06;
  controls.rotateSpeed = 0.55;
  controls.zoomSpeed = 0.8;
  controls.enablePan = false;
  controls.minDistance = 20;
  controls.maxDistance = 900;
  controls.autoRotateSpeed = 0.12;

  // Slow drift when nobody is touching the controls
  const IDLE_SECONDS = 6;
  let idleTime = 0;
  controls.addEventListener('start', () => {
    idleTime = 0;
    controls.autoRotate = false;
  });

  let focus = null; // the planet we follow, or null for the overview
  let flight = null;
  const lastFocusPosition = new THREE.Vector3();

  // Shifts the picture so the planet isn't hidden behind the info panel
  const viewShift = { x: 0, y: 0, targetX: 0, targetY: 0 };

  // Camera spot near a planet, on its sunlit side, picked so that no other
  // planet sits right behind it.
  // `space` is the share of the screen not covered by a panel: { width, height } from 0 to 1.
  function closeUpOffset(planet, others, space) {
    const position = planet.group.position;
    const toSun = position.clone().negate().normalize();

    const vHalf = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
    const fitV = vHalf * space.height;
    const fitH = vHalf * camera.aspect * space.width;
    // the planet (with rings) fills about two thirds of the free area
    const extent = (planet.radius * (planet.ring ? 2.35 : 1.05)) / 0.66;
    const distance = Math.max(planet.radius * 3, extent / Math.min(fitV, fitH));

    // Try a ring of spots around the sunlit side and keep the one with the
    // clearest background. Bigger planets count as bigger obstacles.
    // half the angle across the screen's diagonal: anything inside it is in the picture
    const inView = Math.atan(vHalf * Math.sqrt(1 + camera.aspect * camera.aspect));
    let best = null;
    const up = new THREE.Vector3(0, 1, 0);
    const pole = up.clone().applyQuaternion(planet.tilt.quaternion);
    // Only spots close to the Sun's side: the planet is mostly lit, with at most a thin
    // crescent of shadow, and the Sun is behind the camera instead of behind the planet.
    for (let angle = -45; angle <= 45; angle += 15) {
      for (const height of [0.1, 0.25, 0.42]) {
        const offset = toSun.clone()
          .applyAxisAngle(up, THREE.MathUtils.degToRad(angle))
          .add(new THREE.Vector3(0, height, 0))
          .normalize()
          .multiplyScalar(distance);
        const eye = position.clone().add(offset);
        const look = position.clone().sub(eye).normalize();

        let clearance = Math.PI;
        for (const other of others) {
          if (other === planet) continue;
          const dir = other.group.position.clone().sub(eye);
          const reach = Math.atan((other.radius * (other.ring ? 2.3 : 1)) / dir.length());
          if (dir.dot(look) > 0) clearance = Math.min(clearance, look.angleTo(dir.normalize()) - reach);
        }
        // a preference for seeing more of the day side, with a little shadow at one edge
        // for depth, and for seeing rings nicely open: not edge-on, not from straight above
        const phase = offset.angleTo(toSun);
        let score = -Math.abs(phase - 0.45) * 0.8;
        if (clearance < inView) score -= (inView - clearance) * 3;
        if (planet.ring) score -= Math.abs(Math.abs(look.dot(pole)) - 0.42) * 1.2; // about 25 degrees open
        if (!best || score > best.score) best = { offset, score };
      }
    }
    return best.offset;
  }

  function startFlight(getGoal, duration, done) {
    flight = {
      fromCamera: camera.position.clone(),
      fromTarget: controls.target.clone(),
      getGoal,
      duration: reducedMotion ? Math.min(duration, 0.6) : duration,
      elapsed: 0,
      done,
    };
    controls.enabled = false;
  }

  function flyTo(planet, others, space = { width: 1, height: 1 }) {
    focus = planet;
    const offset = closeUpOffset(planet, others, space);
    // longer trips take a little longer
    const duration = THREE.MathUtils.clamp(1.6 + camera.position.distanceTo(planet.group.position) / 220, 1.8, 3.2);
    startFlight(
      () => ({ target: planet.group.position, camera: planet.group.position.clone().add(offset) }),
      duration,
      () => {
        lastFocusPosition.copy(planet.group.position);
        controls.minDistance = planet.radius * (planet.ring ? 2.6 : 1.6);
        idleTime = 0;
        controls.maxDistance = 220;
      }
    );
    lastFocusPosition.copy(planet.group.position);
  }

  function flyHome(duration = 2.4) {
    focus = null;
    const home = overviewPosition(camera);
    startFlight(() => ({ target: new THREE.Vector3(), camera: home }), duration, () => {
      controls.minDistance = 20;
      controls.maxDistance = 900;
    });
  }

  function update(delta) {
    if (flight) {
      flight.elapsed += delta;
      const t = Math.min(flight.elapsed / flight.duration, 1);
      const k = easeInOut(t);
      const goal = flight.getGoal();
      moveAlongArc(flight.fromCamera, goal.camera, k, camera.position);
      controls.target.lerpVectors(flight.fromTarget, goal.target, k);
      if (t === 1) {
        const done = flight.done;
        flight = null;
        controls.enabled = true;
        done?.();
      }
    } else if (focus) {
      // follow the planet as it moves along its orbit
      const move = focus.group.position.clone().sub(lastFocusPosition);
      camera.position.add(move);
      controls.target.add(move);
      lastFocusPosition.copy(focus.group.position);
    }

    idleTime += delta;
    controls.autoRotate = !reducedMotion && !flight && idleTime > IDLE_SECONDS;
    controls.update(delta);
    applyViewShift(delta);
  }

  // Moves the camera on a curve around the sun instead of a straight line,
  // so it never cuts through the sun, and rises a little above the planets
  // halfway so it doesn't brush past them either.
  const fromSpherical = new THREE.Spherical();
  const toSpherical = new THREE.Spherical();
  const arc = new THREE.Spherical();
  function moveAlongArc(from, to, k, out) {
    fromSpherical.setFromVector3(from);
    toSpherical.setFromVector3(to);
    let turn = toSpherical.theta - fromSpherical.theta;
    turn = Math.atan2(Math.sin(turn), Math.cos(turn)); // shortest way round
    const lift = Math.sin(Math.PI * k) * (0.12 + Math.abs(turn) * 0.12);
    arc.radius = THREE.MathUtils.lerp(fromSpherical.radius, toSpherical.radius, k);
    arc.theta = fromSpherical.theta + turn * k;
    arc.phi = Math.max(0.15, THREE.MathUtils.lerp(fromSpherical.phi, toSpherical.phi, k) - lift);
    return out.setFromSpherical(arc);
  }

  function applyViewShift(delta) {
    const k = Math.min(1, delta * 5);
    viewShift.x += (viewShift.targetX - viewShift.x) * k;
    viewShift.y += (viewShift.targetY - viewShift.y) * k;
    const width = window.innerWidth;
    const height = window.innerHeight;
    if (Math.abs(viewShift.x) < 0.5 && Math.abs(viewShift.y) < 0.5) {
      if (camera.view?.enabled) camera.clearViewOffset();
    } else {
      camera.setViewOffset(width, height, viewShift.x, viewShift.y, width, height);
    }
  }

  return {
    controls,
    flyTo,
    flyHome,
    update,
    // drop the current planet and any flight, without moving the camera
    stop() {
      focus = null;
      flight = null;
      controls.minDistance = 20;
      controls.maxDistance = 900;
    },
    // used while something else (the intro) moves the camera
    updateView(delta) {
      applyViewShift(delta);
    },
    get focus() {
      return focus;
    },
    get flying() {
      return flight !== null;
    },
    // pixels to move the picture: positive x moves it left, positive y moves it up
    setViewShift(x, y) {
      viewShift.targetX = x;
      viewShift.targetY = y;
    },
  };
}
