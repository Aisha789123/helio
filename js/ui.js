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

  // Called every frame, but only touches the page when the text changes
  return function updateDate(date) {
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
    const state = sameDay ? 'Today' : date < now ? 'In the past' : 'In the future';
    if (state !== lastStatus) {
      status.textContent = state;
      status.classList.toggle('is-today', sameDay);
      todayButton.classList.toggle('is-away', !sameDay);
      lastStatus = state;
    }
  };
}
