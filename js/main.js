import * as THREE from 'three';
import { createScene } from './scene.js';
import { createCameraRig, overviewDistance } from './camera.js';

const canvas = document.querySelector('#scene');
const world = createScene(canvas);
const rig = createCameraRig(world.camera, canvas);

const overview = overviewDistance(world.camera, 120);
world.camera.position.set(0, overview * 0.42, overview * 0.9);

const clock = new THREE.Clock();
let frameId = null;
let elapsed = 0;

function frame() {
  frameId = requestAnimationFrame(frame);
  // cap the step so a slow frame doesn't make things jump
  const delta = Math.min(clock.getDelta(), 0.1);
  elapsed += delta;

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
    clock.getDelta();
    frame();
  }
});

frame();
