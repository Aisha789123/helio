import * as THREE from 'three';
import { overviewPosition } from './camera.js';

const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const easeOut = (t) => 1 - Math.pow(1 - t, 3);
const easeOutBack = (t) => 1 + 2.2 * Math.pow(t - 1, 3) + 1.2 * Math.pow(t - 1, 2);
const clamp01 = (t) => Math.min(Math.max(t, 0), 1);
// progress of a step that starts at `start` and lasts `length` seconds
const step = (time, start, length) => clamp01((time - start) / length);

// Timeline, in seconds
const CAMERA_END = 6.2;
const SUN_START = 0.6;
const PLANETS_START = 2.4;
const PLANET_GAP = 0.3;
const TITLE_IN = 5.4;
const TITLE_OUT = 8.6;
const END = 9.2;

export function createIntro({ world, rig, planets, orbitLines, belt, onDone }) {
  const camera = world.camera;
  const title = document.querySelector('#intro-title');
  const skipButton = document.querySelector('#skip-button');

  let time = 0;
  let running = false;

  // camera path: start far out and low, swing round to the overview
  const end = new THREE.Spherical().setFromVector3(overviewPosition(camera));
  const start = new THREE.Spherical(end.radius * 5.5, THREE.MathUtils.degToRad(84), end.theta + 1.5);
  const current = new THREE.Spherical();

  function setScene(t) {
    const k = easeInOut(step(t, 0, CAMERA_END));
    current.radius = THREE.MathUtils.lerp(start.radius, end.radius, k);
    current.phi = THREE.MathUtils.lerp(start.phi, end.phi, k);
    current.theta = THREE.MathUtils.lerp(start.theta, end.theta, k);
    camera.position.setFromSpherical(current);
    camera.lookAt(0, 0, 0);

    world.sun.setGlow(easeOut(step(t, SUN_START, 2.2)));

    planets.list.forEach((planet, i) => {
      const p = step(t, PLANETS_START + i * PLANET_GAP, 1.1);
      planet.group.scale.setScalar(Math.max(easeOutBack(p), 0.0001));
      orbitLines.setFade(planet.data.id, easeOut(p));
      if (planet === planets.earth) planets.moon.group.scale.setScalar(Math.max(easeOut(p), 0.0001));
    });

    const beltIn = easeOut(step(t, PLANETS_START + 1.2, 2.2));
    belt.setOpacity(beltIn);
  }

  function finish() {
    running = false;
    setScene(END);
    title.classList.remove('is-visible');
    skipButton.hidden = true;
    document.body.classList.remove('is-intro');
    rig.controls.target.set(0, 0, 0);
    onDone?.();
  }

  skipButton.addEventListener('click', () => {
    if (!running) return;
    // jump the camera straight to the end and fade the title quickly
    finish();
  });

  return {
    get running() {
      return running;
    },
    prepare() {
      setScene(0);
    },
    start() {
      running = true;
      time = 0;
    },
    skip: finish,
    update(delta) {
      if (!running) return;
      time += delta;
      setScene(time);
      if (time > TITLE_IN && time < TITLE_OUT) title.classList.add('is-visible');
      if (time >= TITLE_OUT) {
        title.classList.remove('is-visible');
        document.body.classList.remove('is-intro');
      }
      if (time >= END) finish();
    },
  };
}
