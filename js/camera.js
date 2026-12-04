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

// Where the camera sits when looking at the whole system
export function overviewPosition(camera, target = new THREE.Vector3()) {
  const portrait = camera.aspect < 1;
  const distance = overviewDistance(camera, portrait ? 66 : 118);
  return target.set(distance * 0.12, distance * 0.42, distance * 0.9);
}

export function createCameraRig(camera, domElement, { reducedMotion = false } = {}) {
  const controls = new OrbitControls(camera, domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.06;
  controls.rotateSpeed = 0.55;
  controls.zoomSpeed = 0.8;
  controls.enablePan = false;
  controls.minDistance = 14;
  controls.maxDistance = 1400;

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
      controls.minDistance = 14;
      controls.maxDistance = 1400;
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

    controls.update();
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
