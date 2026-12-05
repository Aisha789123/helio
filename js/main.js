import * as THREE from 'three';
import { createScene } from './scene.js';
import { createCameraRig, overviewPosition, fitOverview } from './camera.js';
import { createPlanets } from './planets.js';
import { createOrbitLines } from './orbit-lines.js';
import { createAsteroidBelt } from './asteroids.js';
import { createSimClock } from './time.js';
import { initTimeControls, initPlanetBar, initPanel, initLabels, formatDate } from './ui.js';
import { initBirthday } from './birthday.js';
import { createIntro } from './intro.js';
import { createGalaxyView } from './galaxy.js';
import { createCinematic } from './cinematic.js';
import { loadingManager, fillMissingTextures } from './textures.js';
import { planets as planetData } from './data/planets.js';

const smallScreen = window.matchMedia('(max-width: 760px)');
const stackedLayout = window.matchMedia('(max-width: 1060px)');
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---------- loading screen ----------

const loaderFill = document.querySelector('#loader-fill');
const loaderText = document.querySelector('#loader-text');
let loaded = false;

loadingManager.onProgress = (url, done, total) => {
  const share = done / total;
  loaderFill.style.transform = `scaleX(${share})`;
  loaderText.textContent = `Loading the planets · ${Math.round(share * 100)}%`;
};
loadingManager.onLoad = () => onLoaded();
// never leave people stuck on the loader if a file hangs
setTimeout(() => {
  if (!loaded) console.error('Loading took longer than 15 seconds, starting without the missing files');
  onLoaded();
}, 15000);

const canvas = document.querySelector('#scene');
const world = createScene(canvas);
const rig = createCameraRig(world.camera, canvas, { reducedMotion });
const DEFAULT_SPEED = 1; // one minute per second
const clock = createSimClock({ speedIndex: DEFAULT_SPEED });

const planets = createPlanets(world.system);
const orbitLines = createOrbitLines(world.system, planets.list, clock.date, world.renderer);
const belt = createAsteroidBelt(world.system, { count: smallScreen.matches ? 3500 : 6000 });

planets.update(clock.date, 0, 0);
fitOverview(world.camera, planets.list);
overviewPosition(world.camera, world.camera.position);

// ---------- selecting planets ----------

const updateDate = initTimeControls(clock, {
  onToday: () => {
    if (birthday.isOpen) return backToToday();
    clock.setSpeed(DEFAULT_SPEED);
    clock.goTo(new Date(), reducedMotion ? 0.4 : 1.6);
  },
});
const planetBar = initPlanetBar(planetData, select);
const labels = initLabels(planets.list, select);
const panel = initPanel(planetData, { onClose: deselect, onNavigate: select });
const birthday = initBirthday({ onShow: showBirthday, onBackToToday: backToToday });

function select(id) {
  const planet = planets.byId(id);
  if (rig.focus === planet || galaxy.active || cinematic.active) return;
  if (intro.running) intro.skip();
  if (birthday.isOpen) birthday.close();
  // open the panel first, so we know how much of the screen is left for the planet
  panel.open(planet.data);
  rig.flyTo(planet, planets.list, freeSpace(panel.panel));
  planetBar.setActive(id);
  labels.setVisible(false);
  orbitLines.highlight(id);
  updateViewShift();
}

// When a panel closes while focus is inside it, put focus back somewhere sensible
function restoreFocus(container, fallback) {
  if (container.contains(document.activeElement)) fallback.focus({ preventScroll: true });
}

function deselect() {
  if (!rig.focus) return;
  const active = document.querySelector('#planet-bar [aria-current="true"]');
  if (active) restoreFocus(panel.panel, active);
  rig.flyHome();
  panel.close();
  planetBar.setActive(null);
  labels.setVisible(true);
  orbitLines.highlight(null);
  updateViewShift();
}

// ---------- birthday ----------

function showBirthday(birth) {
  if (panel.isOpen) deselect();
  birthday.close();
  birthday.fill(birth);
  clock.setPlaying(false);
  updateDate.special = { day: formatDate(birth), text: 'Your birthday' };

  // longer trips back in time get a little more time to play out
  const years = Math.abs(clock.date - birth) / (365.25 * 86400000);
  const duration = reducedMotion ? 0.8 : Math.min(6.5, 3.2 + years * 0.04);
  clock.goTo(birth, duration, () => {
    birthday.open();
    updateViewShift();
  });
}

function backToToday() {
  restoreFocus(birthday.panel, document.querySelector('#birthday-button'));
  birthday.close();
  updateViewShift();
  clock.goTo(new Date(), reducedMotion ? 0.6 : 2.6, () => {
    updateDate.special = null;
    clock.setSpeed(DEFAULT_SPEED);
    clock.setPlaying(true);
  });
}

// ---------- through the galaxy ----------

const galaxy = createGalaxyView({
  world,
  rig,
  planets,
  reducedMotion,
  onExited: () => labels.setVisible(true),
});
const galaxyUi = document.querySelector('#galaxy-ui');
const galaxyButton = document.querySelector('#galaxy-button');

function enterGalaxy() {
  if (galaxy.active || cinematic.active) return;
  if (intro.running) intro.skip();
  if (panel.isOpen) {
    panel.close();
    planetBar.setActive(null);
    orbitLines.highlight(null);
  }
  if (birthday.isOpen) backToToday();
  rig.stop();
  rig.setViewShift(0, 0);
  labels.setVisible(false);
  document.body.classList.add('is-galaxy');
  galaxyUi.removeAttribute('inert');
  galaxyUi.setAttribute('aria-hidden', 'false');
  galaxy.enter();
  document.querySelector('#galaxy-back').focus({ preventScroll: true });
}

function leaveGalaxy() {
  if (!galaxy.active || galaxy.leaving) return;
  galaxy.exit();
  document.body.classList.remove('is-galaxy');
  galaxyUi.setAttribute('inert', '');
  galaxyUi.setAttribute('aria-hidden', 'true');
  galaxyButton.focus({ preventScroll: true });
  updateViewShift();
}

galaxyButton.addEventListener('click', enterGalaxy);
document.querySelector('#galaxy-back').addEventListener('click', leaveGalaxy);

// Share of the screen a panel leaves free, as fractions of width and height
function freeSpace(element) {
  if (smallScreen.matches) return { width: 1, height: 1 - element.offsetHeight / window.innerHeight };
  return { width: 1 - element.offsetWidth / window.innerWidth, height: 1 };
}

// Keep the planet in the visible part of the screen when a panel is open
// and keep the overview clear of the controls at the bottom on small screens.
function updateViewShift() {
  const open = panel.isOpen ? panel.panel : birthday.isOpen ? birthday.panel : null;
  document.body.classList.toggle('has-panel', open !== null);
  if (!open) return rig.setViewShift(0, stackedLayout.matches && world.camera.aspect >= 1 ? 70 : 0);
  // offset sizes ignore the slide-in transform, so this works mid-animation
  if (smallScreen.matches) rig.setViewShift(0, open.offsetHeight / 2);
  else rig.setViewShift(open.offsetWidth / 2, 0);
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
  // on touch screens there's no Esc key, so a tap ends the film
  if (cinematic.active) return stopCinematic();
  if (intro.running || galaxy.active) return;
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
  if (document.querySelector('dialog[open]')) return;
  if (event.key.toLowerCase() === 'c' && !event.ctrlKey && !event.metaKey && !event.altKey && !isTyping(event.target)) {
    return cinematic.active ? stopCinematic() : startCinematic();
  }
  if (event.key !== 'Escape') return;
  if (cinematic.active) return stopCinematic();
  if (intro.running) return intro.skip();
  if (galaxy.active) return leaveGalaxy();
  if (panel.isOpen) deselect();
  else if (birthday.isOpen) backToToday();
});

// ---------- intro ----------

const intro = createIntro({
  world,
  rig,
  orbitLines,
  belt,
  onDone: () => {
    labels.setVisible(true);
    updateViewShift();
  },
});
intro.prepare();
labels.setVisible(false);

// ---------- cinematic ----------

const cinematic = createCinematic({ world, rig, planets, galaxy, warp: intro.warp });
const cinematicButton = document.querySelector('#cinematic-button');

function startCinematic() {
  if (cinematic.active) return;
  if (intro.running) intro.skip();
  if (galaxy.active) {
    galaxy.reset();
    document.body.classList.remove('is-galaxy');
    galaxyUi.setAttribute('inert', '');
    galaxyUi.setAttribute('aria-hidden', 'true');
  }
  if (panel.isOpen) {
    panel.close();
    planetBar.setActive(null);
    orbitLines.highlight(null);
  }
  if (birthday.isOpen) backToToday();
  rig.setViewShift(0, 0);
  labels.setVisible(false);
  document.activeElement?.blur();
  cinematic.start();
}

function stopCinematic() {
  if (!cinematic.active) return;
  cinematic.stop();
  labels.setVisible(true);
  updateViewShift();
  cinematicButton.focus({ preventScroll: true });
}

cinematicButton.addEventListener('click', startCinematic);

function isTyping(element) {
  return element instanceof HTMLElement && (element.isContentEditable || /^(input|textarea|select)$/i.test(element.tagName));
}

function onLoaded() {
  if (loaded) return;
  loaded = true;
  fillMissingTextures();
  try {
    world.compileAll();
  } catch (error) {
    // the shaders will still be built on first use, just with a small hitch
    console.error('Could not prepare the shaders up front:', error);
  }
  document.querySelector('#loader').classList.add('is-done');
  document.body.classList.remove('is-loading');
  // ?cinematic=1 goes straight into the film
  if (new URLSearchParams(location.search).get('cinematic') === '1') {
    intro.skip();
    startCinematic();
  } else if (reducedMotion) intro.skip();
  else intro.start();
}

// ---------- render loop ----------

const timer = new THREE.Clock();
let frameId = null;
let elapsed = 0;

// The Sun's glow eases down in close-ups so the planet never washes out
let sunGlow = 1;
function easeSunGlow(target, delta) {
  sunGlow += (target - sunGlow) * Math.min(1, delta * 2.5);
  world.sun.setGlow(sunGlow);
}

function frame() {
  frameId = requestAnimationFrame(frame);
  // cap the step so a slow frame doesn't make things jump
  const delta = Math.min(timer.getDelta(), 0.1);
  elapsed += delta;

  clock.tick(delta);
  const date = clock.date;
  planets.update(date, clock.rate, delta);
  // the film only has a few seconds for the galaxy part, so the spirals grow faster there
  galaxy.update(cinematic.active ? delta * 1.8 : delta);
  belt.update(date, world.camera);
  for (const planet of planets.list) orbitLines.setProgress(planet.data.id, planet.progress);
  updateDate(date);

  if (intro.running) {
    intro.update(delta);
    rig.updateView(delta);
  } else if (cinematic.active) {
    const shot = cinematic.update(delta);
    rig.updateView(delta);
    orbitLines.setShown(shot.orbits, delta);
    belt.fadeTo(shot.orbits, delta);
    easeSunGlow(shot.glow, delta);
  } else if (galaxy.active) {
    rig.updateView(delta);
    // orbit trails and the belt make way for the spirals, and come back on the way out
    const back = galaxy.leaving ? 1 : 0;
    orbitLines.setShown(back, delta);
    belt.fadeTo(back, delta);
    easeSunGlow(1, delta);
  } else {
    rig.update(delta);
    // close-ups stay clean: no orbit lines, and the belt only near Mars and Jupiter
    const focusId = rig.focus?.data.id;
    orbitLines.setShown(focusId ? 0 : 1, delta);
    belt.fadeTo(!focusId || focusId === 'mars' || focusId === 'jupiter' ? 1 : 0, delta);
    easeSunGlow(focusId ? 0.4 : 1, delta);
  }
  world.sky.group.position.copy(world.camera.position);
  // with reduced motion the sun and stars move much more slowly
  world.update(reducedMotion ? elapsed * 0.25 : elapsed);
  labels.update(world.camera, world.sun.radius);
  world.render();
}

window.addEventListener('resize', () => {
  world.resize();
  orbitLines.resize();
  intro.resize();
  fitOverview(world.camera, planets.list);
  cinematic.resize();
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
// lets the loading watchdog know the scripts are running
document.body.dataset.started = 'true';

// ?debug gives the console a handle on the scene
if (new URLSearchParams(location.search).has('debug')) {
  window.helio = { world, planets, orbitLines, belt, clock, rig, galaxy, intro, cinematic };
}

