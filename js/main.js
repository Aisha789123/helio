import * as THREE from 'three';
import { createScene } from './scene.js';
import { createCameraRig, overviewDistance } from './camera.js';
import { createPlanets } from './planets.js';
import { createOrbitLines } from './orbit-lines.js';
import { createAsteroidBelt } from './asteroids.js';
import { createSimClock } from './time.js';
import { initTimeControls } from './ui.js';

const isSmallScreen = window.matchMedia('(max-width: 700px)').matches;

const canvas = document.querySelector('#scene');
const world = createScene(canvas);
const rig = createCameraRig(world.camera, canvas);
const clock = createSimClock();

const updateDate = initTimeControls(clock);

const planets = createPlanets(world.scene);
const orbitLines = createOrbitLines(world.scene, planets.list, clock.date);
const belt = createAsteroidBelt(world.scene, { count: isSmallScreen ? 1800 : 3600 });

const overview = overviewDistance(world.camera, 120);
world.camera.position.set(0, overview * 0.42, overview * 0.9);

const timer = new THREE.Clock();
let frameId = null;
let elapsed = 0;

function frame() {
  frameId = requestAnimationFrame(frame);
  // cap the step so a slow frame doesn't make things jump
  const delta = Math.min(timer.getDelta(), 0.1);
  elapsed += delta;

  clock.tick(delta);
  const date = clock.date;
  planets.update(date, clock.rate, delta);
  belt.update(date);
  for (const planet of planets.list) orbitLines.setProgress(planet.data.id, planet.progress);
  updateDate(date);

  rig.update();
  world.sky.group.position.copy(world.camera.position);
  world.update(elapsed);
  world.renderer.render(world.scene, world.camera);
}

window.addEventListener('resize', world.resize);

// Stop drawing while the tab is in the background
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    cancelAnimationFrame(frameId);
    frameId = null;
  } else if (frameId === null) {
    timer.getDelta();
    frame();
  }
});

frame();

window.__helio = { world, rig, planets, clock, THREE };
