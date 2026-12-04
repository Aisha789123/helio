import * as THREE from 'three';
import { createScene } from './scene.js';
import { createCameraRig, overviewPosition } from './camera.js';
import { createPlanets } from './planets.js';
import { createOrbitLines } from './orbit-lines.js';
import { createAsteroidBelt } from './asteroids.js';
import { createSimClock } from './time.js';
import { initTimeControls, initPlanetBar, initPanel, initLabels } from './ui.js';
import { planets as planetData } from './data/planets.js';

const smallScreen = window.matchMedia('(max-width: 760px)');
const stackedLayout = window.matchMedia('(max-width: 1060px)');
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const canvas = document.querySelector('#scene');
const world = createScene(canvas);
const rig = createCameraRig(world.camera, canvas, { reducedMotion });
const clock = createSimClock({ speedIndex: reducedMotion ? 1 : 2 });

const planets = createPlanets(world.scene);
const orbitLines = createOrbitLines(world.scene, planets.list, clock.date);
const belt = createAsteroidBelt(world.scene, { count: smallScreen.matches ? 1800 : 3600 });

overviewPosition(world.camera, world.camera.position);

// ---------- selecting planets ----------

const updateDate = initTimeControls(clock);
const planetBar = initPlanetBar(planetData, select);
const labels = initLabels(planets.list, select);
const panel = initPanel(planetData, { onClose: deselect, onNavigate: select });

function select(id) {
  const planet = planets.byId(id);
  if (rig.focus === planet) return;
  rig.flyTo(planet);
  panel.open(planet.data);
  planetBar.setActive(id);
  labels.setVisible(false);
  orbitLines.highlight(id);
  updateViewShift();
}

function deselect() {
  if (!rig.focus) return;
  rig.flyHome();
  panel.close();
  planetBar.setActive(null);
  labels.setVisible(true);
  orbitLines.highlight(null);
  updateViewShift();
}

// Keep the planet in the visible part of the screen when the panel is open
// and keep the overview clear of the controls at the bottom on small screens.
function updateViewShift() {
  if (!panel.isOpen) return rig.setViewShift(0, stackedLayout.matches ? 70 : 0);
  // offset sizes ignore the slide-in transform, so this works mid-animation
  if (smallScreen.matches) rig.setViewShift(0, panel.panel.offsetHeight / 2);
  else rig.setViewShift(panel.panel.offsetWidth / 2, 0);
}

// Tap or click on a planet. Planets can be tiny on screen, so we pick the
// nearest one within a comfortable distance instead of exact raycasting.
let pointerStart = null;
canvas.addEventListener('pointerdown', (event) => {
  pointerStart = { x: event.clientX, y: event.clientY, time: performance.now() };
});
canvas.addEventListener('pointerup', (event) => {
  if (!pointerStart) return;
  const moved = Math.hypot(event.clientX - pointerStart.x, event.clientY - pointerStart.y);
  const quick = performance.now() - pointerStart.time < 500;
  pointerStart = null;
  if (moved > 6 || !quick) return;
  const planet = pickPlanet(event.clientX, event.clientY);
  if (planet) select(planet.data.id);
});

const projected = new THREE.Vector3();
function pickPlanet(x, y) {
  let best = null;
  let bestDistance = Infinity;
  for (const planet of planets.list) {
    projected.copy(planet.group.position).project(world.camera);
    if (projected.z > 1) continue;
    const px = (projected.x * 0.5 + 0.5) * window.innerWidth;
    const py = (-projected.y * 0.5 + 0.5) * window.innerHeight;
    const distance = Math.hypot(px - x, py - y);
    const reach = Math.max(28, screenRadius(planet) + 10);
    if (distance < reach && distance < bestDistance) {
      best = planet;
      bestDistance = distance;
    }
  }
  return best;
}

function screenRadius(planet) {
  const distance = world.camera.position.distanceTo(planet.group.position);
  const fov = THREE.MathUtils.degToRad(world.camera.fov);
  return (planet.radius / (distance * Math.tan(fov / 2))) * (window.innerHeight / 2);
}

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && panel.isOpen) deselect();
});

// ---------- render loop ----------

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

  rig.update(delta);
  world.sky.group.position.copy(world.camera.position);
  world.update(elapsed);
  labels.update(world.camera);
  world.renderer.render(world.scene, world.camera);
}

window.addEventListener('resize', () => {
  world.resize();
  updateViewShift();
});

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

updateViewShift();
frame();

window.__helio = { world, rig, planets, clock, THREE, select };
