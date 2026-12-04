// Position math.
// Planets: JPL "Keplerian Elements for Approximate Positions of the Major Planets" (Standish).
// Moon and Sun: the short series from Jean Meeus, "Astronomical Algorithms", good to a fraction of a degree.

import * as THREE from 'three';

const DEG = Math.PI / 180;
const J2000 = 2451545.0;
const DAY_MS = 86400000;

export function julianDate(date) {
  return date.getTime() / DAY_MS + 2440587.5;
}

function normalizeDegrees(angle) {
  return ((angle % 360) + 360) % 360;
}

// Orbital elements for a given date
export function elementsAt(planet, date) {
  const T = (julianDate(date) - J2000) / 36525; // centuries since J2000
  const [a, e, I, L, perihelion, node] = planet.elements.map((value, i) => value + planet.rates[i] * T);
  return { a, e, I, L, perihelion, node };
}

// Kepler's equation M = E - e sin E, solved with Newton's method (angles in radians)
function eccentricAnomaly(M, e) {
  let E = M + e * Math.sin(M);
  for (let i = 0; i < 8; i++) {
    const dE = (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
    E -= dE;
    if (Math.abs(dE) < 1e-10) break;
  }
  return E;
}

// Point on the orbit for an eccentric anomaly, in ecliptic coordinates (AU)
function orbitPoint({ a, e, I, perihelion, node }, E) {
  const xOrbit = a * (Math.cos(E) - e);
  const yOrbit = a * Math.sqrt(1 - e * e) * Math.sin(E);

  const w = (perihelion - node) * DEG; // argument of perihelion
  const O = node * DEG;
  const i = I * DEG;
  const cosW = Math.cos(w), sinW = Math.sin(w);
  const cosO = Math.cos(O), sinO = Math.sin(O);
  const cosI = Math.cos(i), sinI = Math.sin(i);

  return {
    x: (cosW * cosO - sinW * sinO * cosI) * xOrbit + (-sinW * cosO - cosW * sinO * cosI) * yOrbit,
    y: (cosW * sinO + sinW * cosO * cosI) * xOrbit + (-sinW * sinO + cosW * cosO * cosI) * yOrbit,
    z: sinW * sinI * xOrbit + cosW * sinI * yOrbit,
  };
}

// Heliocentric ecliptic position in AU, plus where the planet is along
// its orbit (0..1, measured from perihelion) for the orbit line trail.
export function heliocentricPosition(planet, date) {
  const el = elementsAt(planet, date);
  const M = normalizeDegrees(el.L - el.perihelion);
  const E = eccentricAnomaly(M * DEG, el.e);
  return { ...orbitPoint(el, E), progress: M / 360 };
}

// The full orbit as a list of points, for drawing
export function orbitPath(planet, date, segments = 256) {
  const el = elementsAt(planet, date);
  const points = [];
  for (let k = 0; k <= segments; k++) {
    const E = (k / segments) * Math.PI * 2;
    const M = E - el.e * Math.sin(E);
    points.push({ ...orbitPoint(el, E), progress: M / (Math.PI * 2) });
  }
  return points;
}

// Distances are squashed on a log scale so Neptune and Mercury both fit on
// one screen without the inner planets crowding the sun. The order and the
// direction of every planet stay true; only the scale is bent.
export function sceneDistance(au) {
  return 14 + 36 * Math.log(1 + au);
}

// Ecliptic (x, y, z) in AU -> scene vector. The scene uses y as "up" (ecliptic north).
export function toScene({ x, y, z }, target = new THREE.Vector3()) {
  const r = Math.sqrt(x * x + y * y + z * z);
  const scale = r > 0 ? sceneDistance(r) / r : 0;
  return target.set(x * scale, z * scale, -y * scale);
}

// Geocentric ecliptic longitude/latitude of the Moon and longitude of the Sun (degrees)
export function moonAndSun(date) {
  const d = julianDate(date) - J2000;

  const sunMean = normalizeDegrees(357.5291 + 0.98560028 * d) * DEG; // Sun's mean anomaly
  const sunLongitude = normalizeDegrees(280.459 + 0.98564736 * d + 1.915 * Math.sin(sunMean) + 0.02 * Math.sin(2 * sunMean));

  const L = 218.316 + 13.176396 * d; // Moon's mean longitude
  const M = normalizeDegrees(134.963 + 13.064993 * d) * DEG; // Moon's mean anomaly
  const F = normalizeDegrees(93.272 + 13.22935 * d) * DEG; // argument of latitude
  const D = normalizeDegrees(297.8502 + 12.190749 * d) * DEG; // mean elongation

  const moonLongitude = normalizeDegrees(
    L +
      6.289 * Math.sin(M) +
      1.274 * Math.sin(2 * D - M) +
      0.658 * Math.sin(2 * D) +
      0.214 * Math.sin(2 * M) -
      0.186 * Math.sin(sunMean) -
      0.114 * Math.sin(2 * F)
  );
  const moonLatitude = 5.128 * Math.sin(F);

  return { moonLongitude, moonLatitude, sunLongitude };
}

// Moon phase for a date. Elongation is the angle between Moon and Sun seen from Earth:
// 0 = new, 90 = first quarter, 180 = full, 270 = last quarter.
export function moonPhase(date) {
  const { moonLongitude, sunLongitude } = moonAndSun(date);
  const elongation = normalizeDegrees(moonLongitude - sunLongitude);
  const illumination = (1 - Math.cos(elongation * DEG)) / 2;
  return { elongation, illumination, name: phaseName(elongation) };
}

function phaseName(e) {
  if (e < 10 || e > 350) return 'New Moon';
  if (e < 80) return 'Waxing Crescent';
  if (e <= 100) return 'First Quarter';
  if (e < 170) return 'Waxing Gibbous';
  if (e <= 190) return 'Full Moon';
  if (e < 260) return 'Waning Gibbous';
  if (e <= 280) return 'Last Quarter';
  return 'Waning Crescent';
}

// Direction from Earth to the Moon in scene space
export function moonDirection(date, target = new THREE.Vector3()) {
  const { moonLongitude, moonLatitude } = moonAndSun(date);
  const lon = moonLongitude * DEG;
  const lat = moonLatitude * DEG;
  return target.set(Math.cos(lat) * Math.cos(lon), Math.sin(lat), -Math.cos(lat) * Math.sin(lon));
}

// Greenwich mean sidereal time as an angle (radians). Turning Earth by this
// keeps the right side of the planet facing the Sun.
export function earthRotation(date) {
  const d = julianDate(date) - J2000;
  return normalizeDegrees(280.46061837 + 360.98564736629 * d) * DEG;
}

// Spin angle for other planets. There is no shared zero point for these,
// so this just keeps them turning at the right speed.
export function planetRotation(planet, date) {
  const hours = (julianDate(date) - J2000) * 24;
  const turns = hours / planet.rotationHours;
  return (turns - Math.floor(turns)) * Math.PI * 2;
}
