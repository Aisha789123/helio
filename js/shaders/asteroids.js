// Asteroid belt as points. Each particle only knows its orbit; the shader
// moves it along at its own speed (Kepler's third law), so inner particles
// overtake outer ones and nothing has to be updated per particle on the CPU.

export const beltVertex = /* glsl */ `
  attribute vec3 orbit; // distance from the sun (AU), starting angle, height above the ecliptic (AU)
  attribute float size;
  attribute float shade;

  uniform float days;
  uniform float pixelScale;
  uniform float pixelRatio;

  varying float vLight;

  void main() {
    float au = orbit.x;
    float turnsPerDay = 1.0 / (365.25 * pow(au, 1.5));
    float angle = orbit.y + fract(turnsPerDay * days) * 6.2831853;
    vec3 ecliptic = vec3(au * cos(angle), au * sin(angle), orbit.z);

    // same squashed distance scale as the planets (sceneDistance in orbits.js)
    float r = length(ecliptic);
    float scale = (14.0 + 36.0 * log(1.0 + r)) / r;
    vec3 scenePos = vec3(ecliptic.x, ecliptic.z, -ecliptic.y) * scale;

    vec4 mvPosition = modelViewMatrix * vec4(scenePos, 1.0);
    float pixels = size * pixelScale / -mvPosition.z;
    gl_PointSize = clamp(pixels, 1.0, 4.0) * pixelRatio;
    // particles smaller than a pixel get dimmer instead of smaller
    vLight = shade * min(pixels, 1.0);
    gl_Position = projectionMatrix * mvPosition;
  }
`;

export const beltFragment = /* glsl */ `
  uniform vec3 color;
  uniform float opacity;

  varying float vLight;

  void main() {
    float d = length(gl_PointCoord - 0.5) * 2.0;
    float disc = 1.0 - smoothstep(0.2, 1.0, d);
    gl_FragColor = vec4(color * disc * vLight * opacity, 1.0);
  }
`;
