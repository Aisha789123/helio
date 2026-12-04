import { planets } from './data/planets.js';
import { moonPhase } from './orbits.js';
import { formatDate } from './ui.js';

const $ = (selector) => document.querySelector(selector);
const DAY_MS = 86400000;
const EARTH_YEAR_DAYS = 365.25;

// Parse "YYYY-MM-DD" from the date input as a local date at 10 pm
export function parseBirthday(value) {
  const [year, month, day] = value.split('-').map(Number);
  if (!year || !month || !day) return null;
  return new Date(year, month - 1, day, 22, 0, 0);
}

export function ageOnPlanets(birth, now = new Date()) {
  const days = (now - birth) / DAY_MS;
  return planets.map((planet) => {
    const yearDays = planet.id === 'earth' ? EARTH_YEAR_DAYS : planet.yearDays;
    return { planet, years: days / yearDays };
  });
}

// The next date when a whole number of the planet's years has passed since birth
export function nextPlanetBirthday(birth, planet, now = new Date()) {
  const period = planet.yearDays * DAY_MS;
  const completed = Math.floor((now - birth) / period);
  const date = new Date(birth.getTime() + (completed + 1) * period);
  return { date, turning: completed + 1, inDays: Math.ceil((date - now) / DAY_MS) };
}

export function initBirthday({ onShow, onBackToToday }) {
  const dialog = $('#birthday-dialog');
  const form = $('#birthday-form');
  const input = $('#birthday-input');
  const error = $('#birthday-error');
  const panel = $('#birthday-panel');
  let open = false;

  input.max = toInputValue(new Date());

  function showDialog() {
    error.textContent = '';
    dialog.showModal();
    input.focus();
  }

  $('#birthday-button').addEventListener('click', showDialog);
  $('#birthday-change').addEventListener('click', showDialog);
  $('#birthday-cancel').addEventListener('click', () => dialog.close());
  $('#birthday-close').addEventListener('click', onBackToToday);
  $('#birthday-today').addEventListener('click', onBackToToday);

  // close when tapping the dark area around the dialog
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) dialog.close();
  });

  form.addEventListener('submit', (event) => {
    const birth = parseBirthday(input.value);
    const today = new Date();
    if (!birth) {
      event.preventDefault();
      error.textContent = 'Please pick a date.';
      return;
    }
    if (birth.getFullYear() < 1900) {
      event.preventDefault();
      error.textContent = 'Please pick a date after 1900.';
      return;
    }
    if (birth - today > DAY_MS) {
      event.preventDefault();
      error.textContent = 'That date is in the future.';
      return;
    }
    onShow(birth);
  });

  return {
    get isOpen() {
      return open;
    },
    panel,
    fill(birth) {
      fillPanel(birth);
    },
    open() {
      open = true;
      panel.removeAttribute('inert');
      panel.setAttribute('aria-hidden', 'false');
      panel.classList.add('is-open');
      panel.querySelector('.panel-inner').scrollTop = 0;
    },
    close() {
      open = false;
      panel.setAttribute('inert', '');
      panel.setAttribute('aria-hidden', 'true');
      panel.classList.remove('is-open');
    },
  };
}

function fillPanel(birth) {
  $('#birthday-heading').textContent = formatDate(birth);

  const phase = moonPhase(birth);
  $('#moon-name').textContent = phase.name;
  $('#moon-lit').textContent = `${Math.round(phase.illumination * 100)}% of the Moon was lit`;
  $('#moon-svg').innerHTML = drawMoon(phase.elongation);

  const ages = $('#ages');
  ages.innerHTML = '';
  ageOnPlanets(birth).forEach(({ planet, years }, i) => {
    const item = document.createElement('li');
    item.style.setProperty('--i', i);
    item.style.setProperty('--dot', planet.color);
    const digits = years < 1 ? 2 : 1;
    item.innerHTML = `
      <span class="dot" aria-hidden="true"></span>
      <span class="name">${planet.name}</span>
      <span class="value">${years.toLocaleString('en-GB', { minimumFractionDigits: digits, maximumFractionDigits: digits })}</span>
      <span class="unit">years</span>`;
    ages.append(item);
  });

  // Only the inner planets come around often enough to be worth showing
  const upcoming = $('#next-birthdays');
  upcoming.innerHTML = '';
  ['mercury', 'venus', 'mars'].forEach((id, i) => {
    const planet = planets.find((p) => p.id === id);
    const next = nextPlanetBirthday(birth, planet);
    const item = document.createElement('li');
    item.style.setProperty('--i', i + 8);
    const days = next.inDays === 1 ? 'tomorrow' : `in ${next.inDays} days`;
    item.innerHTML = `
      <span class="name">You turn ${next.turning} on ${planet.name}</span>
      <span class="when">${days}</span>`;
    upcoming.append(item);
  });
}

// Draws the Moon as seen from the northern hemisphere: the lit part is
// the photo, the dark part is the same photo very dim (earthshine).
// elongation: 0 = new, 90 = first quarter, 180 = full, 270 = last quarter.
function drawMoon(elongation) {
  const r = 46;
  const c = 50;
  const e = (elongation * Math.PI) / 180;
  const rx = Math.abs(Math.cos(e)) * r;
  const waxing = elongation < 180;
  const gibbous = elongation > 90 && elongation < 270;

  let lit;
  if (waxing) {
    lit = `M ${c} ${c - r} A ${r} ${r} 0 0 1 ${c} ${c + r} A ${rx} ${r} 0 0 ${gibbous ? 1 : 0} ${c} ${c - r} Z`;
  } else {
    lit = `M ${c} ${c - r} A ${r} ${r} 0 0 0 ${c} ${c + r} A ${rx} ${r} 0 0 ${gibbous ? 0 : 1} ${c} ${c - r} Z`;
  }

  return `
    <defs>
      <clipPath id="moon-disc"><circle cx="${c}" cy="${c}" r="${r}"/></clipPath>
      <clipPath id="moon-lit"><path d="${lit}"/></clipPath>
      <radialGradient id="moon-shade" cx="0.5" cy="0.5" r="0.5">
        <stop offset="0.7" stop-color="#000" stop-opacity="0"/>
        <stop offset="1" stop-color="#000" stop-opacity="0.45"/>
      </radialGradient>
    </defs>
    <circle cx="${c}" cy="${c}" r="${r + 3}" fill="none" stroke="rgba(244,237,225,0.08)"/>
    <g clip-path="url(#moon-disc)">
      <rect width="100" height="100" fill="#0e1019"/>
      <image href="assets/textures/2k_moon.jpg" x="${c - r}" y="${c - r}" width="${r * 2}" height="${r * 2}" preserveAspectRatio="xMidYMid slice" opacity="0.1"/>
      <image href="assets/textures/2k_moon.jpg" x="${c - r}" y="${c - r}" width="${r * 2}" height="${r * 2}" preserveAspectRatio="xMidYMid slice" clip-path="url(#moon-lit)" style="filter: brightness(1.35)"/>
      <circle cx="${c}" cy="${c}" r="${r}" fill="url(#moon-shade)"/>
    </g>`;
}

function toInputValue(date) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}
