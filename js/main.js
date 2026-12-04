import * as THREE from 'three';
import { createScene } from './scene.js';
import { createCameraRig, overviewDistance } from './camera.js';
import { createPlanets, spinPlanet } from './planets.js';

const canvas = document.querySelector('#scene');
const world = createScene(canvas);
const rig = createCameraRig(world.camera, canvas);

const planets = createPlanets(world.scene);

// For now, line the planets up along one axis
planets.list.forEach((planet, i) => planet.group.position.set(20 + i * 14, 0, 0));
planets.moon.group.position.copy(planets.earth.group.position).add(new THREE.Vector3(2.6, 0, 0));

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
  for (const planet of planets.list) {
    const rate = (Math.PI * 2) / planet.data.rotationHours * 2;
    spinPlanet(planet, planet.spin + rate * delta, rate, delta);
  }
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
window.__helio = { world, rig, planets, THREE };
