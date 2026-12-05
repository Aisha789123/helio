import * as THREE from 'three';
import { overviewPosition } from './camera.js';
import { warpState } from './intro.js';

// Cinematic mode: a 20 second camera film that loops, made for screen recordings.
//
//   0 - 2   warp streaks that fold into a point
//   2 - 6   burst into the system and fly low past Saturn's rings
//   6 - 11  swoop over to Earth: city lights on the night side, the Moon nearby
//  11 - 14  pull back to the whole system, turning slowly
//  14 - 20  through the galaxy, the spirals growing
//
// Every shot is a point to look at, a direction and a distance. They're all
// eased and blend into each other, so the camera never jumps.

const LENGTH = 20;
const COLLAPSE_START = 1.5;
const WARP_END = 2;
const BURST_START = 1.95;
const SATURN_END = 6;
const EARTH_ARRIVE = 9.2;
const EARTH_END = 11;
const WIDE_END = 14;

const UP = new THREE.Vector3(0, 1, 0);
const ORIGIN = new THREE.Vector3();

const smooth = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const clamp01 = (t) => Math.min(Math.max(t, 0), 1);
const step = (t, from, to) => clamp01((t - from) / (to - from));
// between two distances, evenly in how big things look rather than in units
const logLerp = (a, b, k) => a * Math.pow(b / a, k);

const turn = new THREE.Quaternion();
const partTurn = new THREE.Quaternion();
function blendDirection(a, b, k, out) {
  turn.setFromUnitVectors(a, b);
  partTurn.identity().slerp(turn, k);
  return out.copy(a).applyQuaternion(partTurn);
}

export function createCinematic({ world, rig, planets, galaxy, warp, onStop }) {
  const camera = world.camera;
  let active = false;
  let time = 0;
  let travel = 0;
  let inGalaxy = false;

  const shots = {};
  const pivot = new THREE.Vector3();
  const dir = new THREE.Vector3();
  const temp = new THREE.Vector3();

  // Works out the shots for where the planets are now and for this screen shape
  function planShots() {
    const tanV = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
    const tanH = tanV * camera.aspect;
    const tanMin = Math.min(tanV, tanH);

    const home = overviewPosition(camera);
    shots.farDirection = home.clone().normalize();
    shots.farDistance = home.length() * 14;

    // Saturn: seen from the sunlit side, just above the plane of the rings
    const saturn = planets.byId('saturn');
    shots.saturn = saturn.group.position.clone();
    const pole = UP.clone().applyQuaternion(saturn.tilt.quaternion);
    const out = shots.saturn.clone().addScaledVector(pole, -shots.saturn.dot(pole)).normalize();
    const across = new THREE.Vector3().crossVectors(pole, out).normalize();
    shots.saturnPole = pole;
    shots.saturnDirection = out.clone().negate().addScaledVector(across, 0.55).normalize().addScaledVector(pole, 0.13).normalize();
    // close enough that the rings run past the edge of the picture
    const ringEdge = saturn.radius * 2.3;
    shots.saturnDistance = Math.max(15, (ringEdge * 0.9) / tanH);

    // Earth: from just past the edge of the day side, so the city lights on the
    // night side show next to the sunlit clouds. Of the spots that do that, take
    // one with no other planet in the background, and the Moon on our side.
    shots.earth = planets.earth.group.position.clone();
    const toSun = shots.earth.clone().negate().normalize();
    const side = new THREE.Vector3().crossVectors(UP, toSun).normalize();
    const toMoon = planets.moon.group.position.clone().sub(shots.earth).normalize();
    const inView = Math.atan(Math.hypot(tanV, tanH)) + 0.1;
    let best = null;
    for (const sign of [1, -1]) {
      for (const height of [0.22, -0.22, 0.45, -0.45, 0.7]) {
        const candidate = side.clone().multiplyScalar(0.85 * sign).addScaledVector(toSun, -0.3).addScaledVector(UP, height).normalize();
        let score = candidate.dot(toMoon);
        for (const other of planets.list) {
          if (other === planets.earth) continue;
          const toOther = other.group.position.clone().sub(shots.earth).normalize();
          const offCentre = toOther.angleTo(candidate.clone().negate());
          if (offCentre < inView) score -= 2 + (inView - offCentre) * 3;
        }
        if (!best || score > best.score) best = { candidate, score };
      }
    }
    shots.earthDirection = best.candidate;
    shots.earthDistance = planets.earth.radius / (0.33 * tanMin);

    // the whole system, from a little higher than the overview
    const wide = new THREE.Spherical().setFromVector3(home);
    wide.phi = THREE.MathUtils.degToRad(portrait() ? 40 : 58);
    shots.wideDirection = new THREE.Vector3().setFromSpherical(wide).normalize();
    shots.wideDistance = home.length() * (portrait() ? 1 : 1.08);
  }

  const portrait = () => camera.aspect < 1;

  const saturnDirectionAt = (u, out) => out.copy(shots.saturnDirection).applyAxisAngle(shots.saturnPole, 0.5 * (u - 1));
  const earthDirectionAt = (t, out) => out.copy(shots.earthDirection).applyAxisAngle(UP, 0.28 * (t - 10));
  const wideDirectionAt = (t, out) => out.copy(shots.wideDirection).applyAxisAngle(UP, 0.2 * (t - WIDE_END));

  const a = new THREE.Vector3();
  const b = new THREE.Vector3();

  // Sets pivot, dir and returns the distance for time t (before the galaxy part)
  function shotAt(t) {
    if (t < SATURN_END) {
      // burst: very fast at first, then a slow glide that keeps going past the rings
      const p = step(t, BURST_START, SATURN_END);
      const u = 0.86 * (1 - Math.pow(1 - p, 5)) + 0.14 * p;
      // aim at Saturn early, while we're still far out, so the way in doesn't cut through the inner planets
      pivot.lerpVectors(ORIGIN, shots.saturn, 1 - Math.pow(1 - step(p, 0, 0.3), 3));
      blendDirection(shots.farDirection, saturnDirectionAt(u, a), smooth(step(p, 0, 0.5)), dir);
      return logLerp(shots.farDistance, shots.saturnDistance, u);
    }
    if (t < EARTH_END) {
      // over to Earth, rising up on the way so we see the planets go by
      const e = smooth(step(t, SATURN_END, EARTH_ARRIVE));
      pivot.lerpVectors(shots.saturn, shots.earth, e);
      blendDirection(shots.saturnDirection, earthDirectionAt(t, a), e, dir);
      return logLerp(shots.saturnDistance, shots.earthDistance, e) * (1 + 1.1 * Math.sin(Math.PI * e));
    }
    // pull back to the whole system, quickly at first so we don't graze the Sun on the way
    const w = smooth(step(t, EARTH_END, WIDE_END));
    const away = 1 - Math.pow(1 - step(t, EARTH_END, WIDE_END), 3);
    pivot.lerpVectors(shots.earth, ORIGIN, w);
    blendDirection(earthDirectionAt(t, a), wideDirectionAt(t, b), smooth(step(t, EARTH_END, EARTH_END + 2.2)), dir);
    return logLerp(shots.earthDistance, shots.wideDistance, away);
  }

  function restart() {
    time = 0;
    travel = 0;
    if (inGalaxy) galaxy.reset();
    inGalaxy = false;
    planShots();
  }

  return {
    get active() {
      return active;
    },

    start() {
      if (active) return;
      active = true;
      rig.stop();
      rig.controls.enabled = false;
      document.body.classList.add('is-cinematic');
      restart();
    },

    stop() {
      if (!active) return;
      active = false;
      if (inGalaxy) galaxy.reset();
      inGalaxy = false;
      warp.mesh.visible = false;
      world.system.visible = true;
      overviewPosition(camera, camera.position);
      camera.up.set(0, 1, 0);
      camera.lookAt(0, 0, 0);
      rig.controls.target.set(0, 0, 0);
      rig.controls.enabled = true;
      document.body.classList.remove('is-cinematic');
      onStop?.();
    },

    resize() {
      if (active) planShots();
    },

    // Moves the camera. Returns what the rest of the scene should do:
    // whether orbit lines show and how bright the Sun is.
    update(delta) {
      time += delta;
      if (time >= LENGTH) restart();

      const warping = time < WARP_END;
      warp.mesh.visible = warping;
      world.system.visible = time >= BURST_START;
      if (warping) {
        const state = warpState(time, COLLAPSE_START, WARP_END);
        travel += state.speed * delta;
        warp.set({ travel, ...state });
      }

      if (time >= WIDE_END) {
        // the galaxy view takes over the camera, starting from where we are
        if (!inGalaxy) {
          inGalaxy = true;
          rig.controls.target.copy(ORIGIN);
          galaxy.enter();
        }
        return { orbits: 0, glow: 1 };
      }

      const distance = shotAt(time);
      camera.up.copy(UP);
      camera.position.copy(pivot).addScaledVector(dir, distance);
      camera.lookAt(temp.copy(pivot));

      const close = time > 3.6 && time < 11.6;
      return { orbits: close ? 0 : 1, glow: close ? 0.45 : 1 };
    },
  };
}
