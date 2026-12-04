// Simulation clock. Keeps its own date that can run faster than real time,
// pause, or glide smoothly to another date.

export const SPEEDS = [
  { label: 'Real time', seconds: 1 },
  { label: '1 min / sec', seconds: 60 },
  { label: '1 hour / sec', seconds: 3600 },
  { label: '1 day / sec', seconds: 86400 },
  { label: '1 week / sec', seconds: 604800 },
  { label: '1 month / sec', seconds: 2629800 },
  { label: '1 year / sec', seconds: 31557600 },
];

const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

export function createSimClock({ speedIndex = 1 } = {}) {
  let time = Date.now();
  let playing = true;
  let speed = speedIndex;
  let glide = null;
  const listeners = new Set();

  const emit = () => listeners.forEach((fn) => fn());

  return {
    get date() {
      return new Date(time);
    },
    get playing() {
      return playing;
    },
    get speedIndex() {
      return speed;
    },
    get gliding() {
      return glide !== null;
    },
    // simulated seconds per real second, used for spin speeds
    get rate() {
      if (glide) return glide.rate;
      return playing ? SPEEDS[speed].seconds : 0;
    },

    tick(delta) {
      if (glide) {
        glide.elapsed += delta;
        const t = Math.min(glide.elapsed / glide.duration, 1);
        const previous = time;
        time = glide.from + (glide.to - glide.from) * easeInOut(t);
        glide.rate = delta > 0 ? (time - previous) / 1000 / delta : 0;
        if (t === 1) {
          glide.done?.();
          glide = null;
        }
      } else if (playing) {
        time += delta * 1000 * SPEEDS[speed].seconds;
      }
    },

    setPlaying(value) {
      playing = value;
      emit();
    },
    setSpeed(index) {
      speed = Math.max(0, Math.min(SPEEDS.length - 1, index));
      emit();
    },
    // Move to a date over `duration` seconds (0 = jump straight there)
    goTo(date, duration = 0, done) {
      if (duration <= 0) {
        time = date.getTime();
        glide = null;
        done?.();
      } else {
        glide = { from: time, to: date.getTime(), duration, elapsed: 0, rate: 0, done };
      }
      emit();
    },
    onChange(fn) {
      listeners.add(fn);
    },
  };
}
