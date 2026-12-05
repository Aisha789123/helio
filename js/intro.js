import * as THREE from 'three';
import { overviewPosition } from './camera.js';
import { warpVertex, warpFragment } from './shaders/warp.js';

const easeIn = (t) => t * t * t;
const easeOut = (t) => 1 - Math.pow(1 - t, 3);
const clamp01 = (t) => Math.min(Math.max(t, 0), 1);
// progress of a step that starts at `start` and lasts `length` seconds
const step = (time, start, length) => clamp01((time - start) / length);

// Timeline, in seconds. Warp, a soft flash, then we arrive at the overview.
const CRUISE_END = 0.5;
const WARP_END = 2.7;
const FLASH_PEAK = 2.9;
const ARRIVE_LENGTH = 1.1;
const UI_IN = 3.3;
const END = 4.0;

const DEPTH = 420;
const TOP_SPEED = 2400; // scene units per second at the end of the warp

export function createIntro({ world, rig, orbitLines, belt, onDone }) {
  const camera = world.camera;
  const skipButton = document.querySelector('#skip-button');
  const flash = document.querySelector('#warp-flash');
  const warp = createWarpField(world.renderer);
  world.scene.add(warp.mesh);

  let time = 0;
  let travel = 0;
  let running = false;

  // we arrive from a little further out and glide into the overview
  const home = new THREE.Vector3();
  const arrival = new THREE.Vector3();

  function placeCamera(k) {
    overviewPosition(camera, home);
    arrival.copy(home).multiplyScalar(1.5);
    arrival.y *= 0.8;
    camera.position.lerpVectors(arrival, home, k);
    camera.lookAt(0, 0, 0);
  }

  function speedAt(t) {
    if (t < CRUISE_END) return 20;
    return 20 + easeIn(step(t, CRUISE_END, WARP_END - CRUISE_END)) * TOP_SPEED;
  }

  function setScene(t, delta) {
    const warping = t < FLASH_PEAK;
    world.system.visible = !warping;
    warp.mesh.visible = warping;

    if (warping) {
      const speed = speedAt(t);
      travel += speed * delta;
      warp.set(travel, Math.min(speed * 0.09, DEPTH * 0.8), 1 - step(t, WARP_END, FLASH_PEAK - WARP_END) * 0.5);
      placeCamera(0);
    } else {
      placeCamera(easeOut(step(t, FLASH_PEAK, ARRIVE_LENGTH)));
    }

    // the flash builds up at the end of the warp and clears as we arrive
    const flashIn = easeIn(step(t, WARP_END - 0.3, FLASH_PEAK - WARP_END + 0.3));
    const flashOut = easeOut(step(t, FLASH_PEAK, 0.9));
    flash.style.opacity = (flashIn * (1 - flashOut)).toFixed(3);

    const settle = easeOut(step(t, FLASH_PEAK + 0.2, 1.2));
    world.sun.setGlow(0.4 + 0.6 * easeOut(step(t, FLASH_PEAK, 0.8)));
    orbitLines.setFadeAll(settle);
    belt.setOpacity(settle);
  }

  function finish() {
    running = false;
    time = END;
    setScene(END, 0);
    skipButton.hidden = true;
    flash.style.opacity = '0';
    document.body.classList.remove('is-intro');
    rig.controls.target.set(0, 0, 0);
    world.scene.remove(warp.mesh);
    warp.dispose();
    onDone?.();
  }

  skipButton.addEventListener('click', () => {
    if (running) finish();
  });

  return {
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

// A tube of stars around the view axis, drawn as soft streaks
function createWarpField(renderer, count = 1400) {
  const base = new THREE.InstancedBufferGeometry();
  base.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, -1, 1, 0, 1, 1, 0], 3));
  base.setIndex([0, 2, 1, 1, 2, 3]);

  const lanes = new Float32Array(count * 2);
  const offsets = new Float32Array(count);
  const shades = new Float32Array(count);
  const tints = new Float32Array(count * 3);
  const palette = ['#ffffff', '#dfe8ff', '#c4d4ff', '#fff1dc'].map((c) => new THREE.Color(c));

  for (let i = 0; i < count; i++) {
    // keep a clear space in the middle so nothing flies straight into the lens
    const radius = 4 + Math.pow(Math.random(), 0.7) * 70;
    const angle = Math.random() * Math.PI * 2;
    lanes.set([Math.cos(angle) * radius, Math.sin(angle) * radius], i * 2);
    offsets[i] = Math.random();
    shades[i] = 0.35 + Math.pow(Math.random(), 2) * 0.9;
    const tint = palette[Math.floor(Math.random() * palette.length)];
    tints.set([tint.r, tint.g, tint.b], i * 3);
  }

  base.setAttribute('lane', new THREE.InstancedBufferAttribute(lanes, 2));
  base.setAttribute('offset', new THREE.InstancedBufferAttribute(offsets, 1));
  base.setAttribute('shade', new THREE.InstancedBufferAttribute(shades, 1));
  base.setAttribute('tint', new THREE.InstancedBufferAttribute(tints, 3));
  base.instanceCount = count;

  const size = new THREE.Vector2();
  const uniforms = {
    travel: { value: 0 },
    stretch: { value: 0 },
    depth: { value: DEPTH },
    width: { value: 2.2 * renderer.getPixelRatio() },
    resolution: { value: renderer.getDrawingBufferSize(size).clone() },
    opacity: { value: 1 },
  };

  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: warpVertex,
    fragmentShader: warpFragment,
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });

  const mesh = new THREE.Mesh(base, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 10;

  return {
    mesh,
    set(travel, stretch, opacity) {
      uniforms.travel.value = travel;
      uniforms.stretch.value = stretch;
      uniforms.opacity.value = opacity;
    },
    resize() {
      renderer.getDrawingBufferSize(uniforms.resolution.value);
    },
    dispose() {
      base.dispose();
      material.dispose();
    },
  };
}
