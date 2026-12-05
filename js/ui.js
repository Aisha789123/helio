import * as THREE from 'three';
import { SPEEDS } from './time.js';

const $ = (selector) => document.querySelector(selector);

const dateFormat = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
const timeFormat = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' });

export function formatDate(date) {
  return dateFormat.format(date);
}

// ---------- time controls ----------

export function initTimeControls(clock, { onToday }) {
  const playButton = $('#play-button');
  const speedInput = $('#speed-input');
  const speedLabel = $('#speed-label');
  const todayButton = $('#today-button');
  const dateText = $('#date-text');
  const clockText = $('#clock-text');
  const status = $('#time-status');

  let lastDate = '';
  let lastClock = '';
  let lastStatus = '';

  function syncControls() {
    const label = SPEEDS[clock.speedIndex].label;
    speedInput.value = clock.speedIndex;
    speedInput.setAttribute('aria-valuetext', label);
    speedLabel.textContent = label;
    playButton.classList.toggle('is-paused', !clock.playing);
    playButton.setAttribute('aria-label', clock.playing ? 'Pause time' : 'Play time');
  }

  playButton.addEventListener('click', () => clock.setPlaying(!clock.playing));
  speedInput.addEventListener('input', () => clock.setSpeed(Number(speedInput.value)));
  todayButton.addEventListener('click', onToday);
  clock.onChange(syncControls);
  syncControls();

  // Called every frame, but only touches the page when the text changes.
  // `special` can mark one day with its own label, like a birthday.
  function updateDate(date) {
    const day = formatDate(date);
    const time = timeFormat.format(date);
    if (day !== lastDate) {
      dateText.textContent = day;
      dateText.dateTime = date.toISOString().slice(0, 10);
      lastDate = day;
    }
    if (time !== lastClock) {
      clockText.textContent = time;
      lastClock = time;
    }

    const now = new Date();
    const sameDay = day === formatDate(now);
    let state = sameDay ? 'Today' : date < now ? 'In the past' : 'In the future';
    if (updateDate.special && updateDate.special.day === day) state = updateDate.special.text;
    if (state !== lastStatus) {
      status.textContent = state;
      status.classList.toggle('is-today', sameDay);
      todayButton.classList.toggle('is-away', !sameDay);
      lastStatus = state;
    }
  }

  updateDate.special = null;
  return updateDate;
}

// ---------- number formatting for the info panel ----------

const number = (value, digits = 0) =>
  value.toLocaleString('en-GB', { minimumFractionDigits: digits, maximumFractionDigits: digits });

export const format = {
  diameter: (km) => `${number(km)} km`,
  distance: (millionKm) =>
    millionKm < 1000 ? `${number(millionKm, 1)} million km` : `${number(millionKm / 1000, 2)} billion km`,
  day: (hours) => (hours < 100 ? `${number(hours, 1)} hours` : `${number(Math.round(hours / 24))} Earth days`),
  year: (days) => (days < 1000 ? `${number(days, days % 1 ? 1 : 0)} days` : `${number(days / 365.25, 1)} years`),
  temperature: (celsius) => `${celsius < 0 ? '−' : ''}${Math.abs(celsius)} °C`,
};

// ---------- planet bar ----------

export function initPlanetBar(planets, onSelect) {
  const bar = $('#planet-bar');
  const buttons = new Map();

  for (const planet of planets) {
    const button = document.createElement('button');
    button.type = 'button';
    button.innerHTML = `<span class="dot" aria-hidden="true"></span>${planet.name}`;
    button.style.setProperty('--dot', planet.color);
    button.addEventListener('click', () => onSelect(planet.id));
    bar.append(button);
    buttons.set(planet.id, button);
  }

  return {
    setActive(id) {
      for (const [key, button] of buttons) {
        button.setAttribute('aria-current', key === id ? 'true' : 'false');
        if (key === id) button.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
      }
    },
  };
}

// ---------- info panel ----------

export function initPanel(planets, { onClose, onNavigate }) {
  const panel = $('#planet-panel');
  const prev = $('#panel-prev');
  const next = $('#panel-next');
  let current = null;

  $('#panel-close').addEventListener('click', onClose);
  prev.addEventListener('click', () => onNavigate(planets[planets.indexOf(current) - 1].id));
  next.addEventListener('click', () => onNavigate(planets[planets.indexOf(current) + 1].id));

  function fill(planet) {
    const index = planets.indexOf(planet);
    $('#panel-order').textContent = `Planet ${index + 1} of 8 from the Sun`;
    $('#panel-name').textContent = planet.name;
    $('#panel-tagline').textContent = planet.tagline;
    $('#stat-diameter').textContent = format.diameter(planet.diameterKm);
    $('#stat-distance').textContent = format.distance(planet.distanceMillionKm);
    $('#stat-day').textContent = format.day(planet.dayHours);
    $('#stat-year').textContent = format.year(planet.yearDays);
    $('#stat-moons').textContent = planet.moons;
    $('#stat-temp').textContent = format.temperature(planet.meanTempC);
    $('#panel-fact').textContent = planet.fact;

    const before = planets[index - 1];
    const after = planets[index + 1];
    prev.hidden = !before;
    next.hidden = !after;
    if (before) prev.textContent = `← ${before.name}`;
    if (after) next.textContent = `${after.name} →`;
  }

  return {
    panel,
    get isOpen() {
      return current !== null;
    },
    open(planet) {
      current = planet;
      fill(planet);
      panel.scrollTop = 0;
      panel.querySelector('.panel-inner').scrollTop = 0;
      panel.removeAttribute('inert');
      panel.setAttribute('aria-hidden', 'false');
      panel.classList.add('is-open');
    },
    close() {
      current = null;
      panel.setAttribute('inert', '');
      panel.setAttribute('aria-hidden', 'true');
      panel.classList.remove('is-open');
    },
  };
}

// ---------- labels next to the planets ----------

const LABEL_PAD_X = 10; // matches the padding in .planet-label
const LABEL_PAD_Y = 8;

export function initLabels(planets, onSelect) {
  const layer = $('#labels');
  const labels = planets.map((planet) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'planet-label';
    button.textContent = planet.data.name;
    button.tabIndex = -1; // the planet bar already covers keyboard users
    button.addEventListener('click', () => onSelect(planet.data.id));
    layer.append(button);
    return { planet, button, width: 0, height: 0, shown: null };
  });
  // larger planets get first pick of a spot when labels crowd together
  labels.sort((a, b) => b.planet.radius - a.planet.radius);

  // sizes change once the web font loads
  const measure = () => {
    for (const label of labels) {
      label.width = label.button.offsetWidth - LABEL_PAD_X * 2;
      label.height = label.button.offsetHeight - LABEL_PAD_Y * 2;
    }
  };
  document.fonts?.ready.then(measure);

  const v = new THREE.Vector3();
  const edge = new THREE.Vector3();
  const right = new THREE.Vector3();

  // A planet (or the sun) on screen: centre and radius in pixels
  function toScreen(position, radius, camera, width, height) {
    v.copy(position).project(camera);
    right.setFromMatrixColumn(camera.matrixWorld, 0).multiplyScalar(radius);
    edge.copy(position).add(right).project(camera);
    return {
      x: (v.x * 0.5 + 0.5) * width,
      y: (-v.y * 0.5 + 0.5) * height,
      r: Math.abs(edge.x - v.x) * 0.5 * width,
      behind: v.z > 1,
    };
  }

  const overlaps = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
  const discBox = (d, grow = 2) => ({ x: d.x - d.r - grow, y: d.y - d.r - grow, w: (d.r + grow) * 2, h: (d.r + grow) * 2 });

  function setShown(label, shown) {
    if (label.shown === shown) return;
    label.shown = shown;
    label.button.classList.toggle('is-hidden', !shown);
  }

  return {
    setVisible(visible) {
      layer.classList.toggle('is-hidden', !visible);
    },
    update(camera, sunRadius) {
      const width = window.innerWidth;
      const height = window.innerHeight;
      if (!labels[0].width) measure();

      // the sun with its corona: labels keep out of the glow, not just the disc
      const sun = toScreen(v.set(0, 0, 0).clone(), sunRadius * 1.8, camera, width, height);
      const discs = labels.map(({ planet }) => toScreen(planet.group.position, planet.radius * planet.group.scale.x, camera, width, height));
      const taken = [discBox(sun)];
      discs.forEach((d) => taken.push(discBox(d)));

      labels.forEach((label, i) => {
        const disc = discs[i];
        // no label needed when the planet is big on screen, or behind us
        if (disc.behind || disc.r > 80) return setShown(label, false);

        const w = label.width;
        const h = label.height;
        const gap = disc.r + 6;
        const spots = [
          { x: disc.x + gap, y: disc.y - h / 2 },
          { x: disc.x - gap - w, y: disc.y - h / 2 },
          { x: disc.x - w / 2, y: disc.y - gap - h },
          { x: disc.x - w / 2, y: disc.y + gap },
        ];
        const ownDisc = i + 1; // index of this planet's own disc in `taken`
        const onScreen = (box) => box.x >= 4 && box.y >= 4 && box.x + w <= width - 4 && box.y + h <= height - 4;
        const spot = spots.find((box) => {
          const rect = { ...box, w, h };
          return onScreen(box) && taken.every((other, k) => k === ownDisc || !overlaps(rect, other));
        });

        if (!spot) return setShown(label, false);
        taken.push({ ...spot, w, h });
        setShown(label, true);
        label.button.style.transform = `translate3d(${(spot.x - LABEL_PAD_X).toFixed(1)}px, ${(spot.y - LABEL_PAD_Y).toFixed(1)}px, 0)`;
      });
    },
  };
}
