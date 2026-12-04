import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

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
// keep the one that gets closest while every planet stays on screen.
const overview = { turn: 0.35, distance: 300 };

export function fitOverview(camera, planets) {
  const portrait = camera.aspect < 1;
  const elevation = THREE.MathUtils.degToRad(portrait ? 40 : 21);
  // the part of the screen planets may use, in -1..1 screen units (leaves room for the UI)
  const box = portrait ? { x: 0.86, top: 0.72, bottom: -0.5 } : { x: 0.9, top: 0.78, bottom: -0.78 };

  const test = camera.clone();
  test.clearViewOffset();
  const point = new THREE.Vector3();

  const fits = (turn, distance) => {
    test.position.setFromSphericalCoords(distance, Math.PI / 2 - elevation, turn);
    test.lookAt(0, 0, 0);
    test.updateMatrixWorld();
    for (const planet of planets) {
      point.copy(planet.group.position).project(test);
      const margin = 0.04;
      if (Math.abs(point.x) > box.x - margin || point.y > box.top - margin || point.y < box.bottom + margin) return false;
    }
    return true;
  };

  let best = null;
  for (let i = 0; i < 48; i++) {
    const turn = (i / 48) * Math.PI * 2;
    // binary search for the closest distance that still fits
    let near = 60;
    let far = 1200;
    if (!fits(turn, far)) continue;
    for (let k = 0; k < 18; k++) {
      const middle = (near + far) / 2;
      if (fits(turn, middle)) far = middle;
      else near = middle;
    }
    if (!best || far < best.distance) best = { turn, distance: far };
  }
  if (best) Object.assign(overview, best, { elevation });
  else overview.elevation = elevation;
}

// Where the camera sits when looking at the whole system
export function overviewPosition(camera, target = new THREE.Vector3()) {
  const elevation = overview.elevation ?? THREE.MathUtils.degToRad(21);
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

  // Camera spot near a planet: a bit towards the sun and above, so it looks lit
  function closeUpOffset(planet) {
    const toSun = planet.group.position.clone().negate().normalize();
    const side = new THREE.Vector3(0, 1, 0).cross(toSun).normalize();
    // fit the planet (and its rings) comfortably, whatever the screen shape
    const distance = Math.max(planet.radius * 4.2, overviewDistance(camera, planet.radius * (planet.ring ? 3.4 : 2.4)));
    return toSun.multiplyScalar(0.55).add(side.multiplyScalar(0.8)).add(new THREE.Vector3(0, 0.32, 0)).normalize().multiplyScalar(distance);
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

  function flyTo(planet, duration = 2.2) {
    focus = planet;
    const offset = closeUpOffset(planet);
    startFlight(
      () => ({ target: planet.group.position, camera: planet.group.position.clone().add(offset) }),
      duration,
      () => {
        lastFocusPosition.copy(planet.group.position);
        controls.minDistance = planet.radius * (planet.ring ? 2.6 : 1.6);
        controls.maxDistance = 220;
      }
    );
    lastFocusPosition.copy(planet.group.position);
  }

  function flyHome(duration = 2) {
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
      camera.position.lerpVectors(flight.fromCamera, goal.camera, k);
      controls.target.lerpVectors(flight.fromTarget, goal.target, k);
      // lift the path a little in the middle so it feels like a curve, not a slide
      camera.position.y += Math.sin(Math.PI * t) * flight.fromCamera.distanceTo(goal.camera) * 0.08;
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
