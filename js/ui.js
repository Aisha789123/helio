import * as THREE from 'three';
import { SPEEDS } from './time.js';

const $ = (selector) => document.querySelector(selector);

const dateFormat = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
const timeFormat = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' });

export function formatDate(date) {
  return dateFormat.format(date);
}

// ---------- time controls ----------

export function initTimeControls(clock) {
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
  todayButton.addEventListener('click', () => clock.goTo(new Date(), 1.6));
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
    return { planet, button };
  });
  // larger planets first, so they keep their spot when labels crowd together
  labels.sort((a, b) => b.planet.radius - a.planet.radius);

  const v = new THREE.Vector3();
  const sunCenter = new THREE.Vector3();
  const sunEdge = new THREE.Vector3();
  const placed = [];

  return {
    setVisible(visible) {
      layer.classList.toggle('is-hidden', !visible);
    },
    update(camera, sunRadius) {
      const width = window.innerWidth;
      const height = window.innerHeight;
      placed.length = 0;

      // the sun's size on screen, so labels can step around it
      sunCenter.set(0, 0, 0).project(camera);
      sunEdge.copy(camera.up).multiplyScalar(sunRadius * 1.6).project(camera);
      const sunX = (sunCenter.x * 0.5 + 0.5) * width;
      const sunY = (-sunCenter.y * 0.5 + 0.5) * height;
      const sunSize = Math.abs(sunEdge.y - sunCenter.y) * 0.5 * height;

      for (const { planet, button } of labels) {
        v.copy(planet.group.position).project(camera);
        if (v.z > 1) {
          button.style.visibility = 'hidden';
          continue;
        }
        const px = (v.x * 0.5 + 0.5) * width;
        const py = (-v.y * 0.5 + 0.5) * height;
        let x = px + 6;
        let y = py - 17;
        // label would run into the sun: put it on the other side of the planet
        const labelWidth = button.offsetWidth;
        if (px < sunX && px + labelWidth > sunX - sunSize && Math.abs(py - sunY) < sunSize) {
          x = px - 6 - labelWidth;
        }
        for (const other of placed) {
          if (Math.abs(other.y - y) < 16 && Math.abs(other.x - x) < 70) y = other.y + 16;
        }
        placed.push({ x, y });
        button.style.visibility = 'visible';
        button.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
      }
    },
  };
}
