import * as THREE from 'three';
import { overviewPosition } from './camera.js';
import { createWarpField, WARP_DEPTH } from './warp.js';

const easeIn = (t) => t * t * t;
const easeOut = (t) => 1 - Math.pow(1 - t, 3);
const clamp01 = (t) => Math.min(Math.max(t, 0), 1);
// progress of a step that starts at `start` and lasts `length` seconds
const step = (time, start, length) => clamp01((time - start) / length);

// Timeline, in seconds. Warp from the first frame, the streaks fold into one
// point, and that point opens up into the solar system as the camera rushes in.
const COLLAPSE_START = 1.45;
const COLLAPSE_END = 1.95;
const BURST_START = 1.85;
const BURST_LENGTH = 1.15;
const UI_IN = 2.5;
const END = BURST_START + BURST_LENGTH;

const START_SPEED = 320; // scene units per second on the first frame
const TOP_SPEED = 2600;
const BURST_FROM = 14; // the camera starts this many times further out than the overview

// Distance flown, rising speed and streak length at time t of a warp
export function warpState(t, collapseStart = COLLAPSE_START, collapseEnd = COLLAPSE_END) {
  const speed = START_SPEED + easeIn(clamp01(t / collapseEnd)) * TOP_SPEED;
  const collapse = easeIn(step(t, collapseStart, collapseEnd - collapseStart));
  return {
    speed,
    stretch: Math.min(speed * 0.1, WARP_DEPTH * 0.8),
    collapse,
    // dimmer as the streaks pile up in the middle, so it never turns into a white flash
    opacity: (1 - 0.55 * collapse) * (1 - step(t, collapseEnd - 0.12, 0.12)),
  };
}

// Camera on its way in: very far out at k = 0 (the system is just a dot),
// slowing down hard as it settles on `home` at k = 1
export function burstPosition(home, k, out) {
  const eased = 1 - Math.pow(1 - k, 4);
  const spherical = new THREE.Spherical().setFromVector3(home);
  spherical.radius *= Math.pow(BURST_FROM, 1 - eased);
  spherical.theta += 0.55 * (1 - eased);
  spherical.phi = Math.max(0.2, spherical.phi - 0.25 * (1 - eased));
  return out.setFromSpherical(spherical);
}

export function createIntro({ world, rig, orbitLines, belt, onDone }) {
  const camera = world.camera;
  const skipButton = document.querySelector('#skip-button');
  const warp = createWarpField(world.renderer);
  world.scene.add(warp.mesh);

  let time = 0;
  let travel = 0;
  let running = false;
  const home = new THREE.Vector3();

  function setScene(t, delta) {
    const warping = t < COLLAPSE_END;
    const bursting = t >= BURST_START;
    world.system.visible = bursting;
    warp.mesh.visible = warping;

    if (warping) {
      const state = warpState(t);
      travel += state.speed * delta;
      warp.set({ travel, ...state });
    }

    overviewPosition(camera, home);
    burstPosition(home, step(t, BURST_START, BURST_LENGTH), camera.position);
    camera.lookAt(0, 0, 0);

    const settle = easeOut(step(t, BURST_START + 0.35, END - BURST_START - 0.35));
    world.sun.setGlow(1);
    orbitLines.setFadeAll(settle);
    belt.setOpacity(settle);
  }

  function finish() {
    running = false;
    time = END;
    setScene(END, 0);
    warp.mesh.visible = false;
    skipButton.hidden = true;
    document.body.classList.remove('is-intro');
    rig.controls.target.set(0, 0, 0);
    onDone?.();
  }

  skipButton.addEventListener('click', () => {
    if (running) finish();
  });

  return {
    warp,
    get running() {
      return running;
    },
    prepare() {
      setScene(0, 0);
    },
    start() {
      running = true;
      time = 0;
      travel = 0;
      setScene(0, 0);
    },
    skip: finish,
    resize() {
      warp.resize();
    },
    update(delta) {
      if (!running) return;
      time += delta;
      setScene(time, delta);
      if (time >= UI_IN) document.body.classList.remove('is-intro');
      if (time >= END) finish();
    },
  };
}
