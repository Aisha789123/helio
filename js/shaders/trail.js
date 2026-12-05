// Orbit trails. Each orbit is a flat ribbon that always faces the screen and
// keeps the same width in pixels. It's brightest right behind the planet and
// fades out along the orbit; the rest of the orbit stays a very faint line.

export const trailVertex = /* glsl */ `
  attribute vec3 neighbor;
  attribute float progress;
  attribute float side;

  uniform vec2 resolution;
  uniform float width;

  varying float vProgress;
  varying float vSide;

  void main() {
    vec4 clip = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    vec4 next = projectionMatrix * modelViewMatrix * vec4(neighbor, 1.0);

    vec2 dir = next.xy / next.w * resolution - clip.xy / clip.w * resolution;
    dir = length(dir) > 0.0001 ? normalize(dir) : vec2(1.0, 0.0);
    vec2 normal = vec2(-dir.y, dir.x);
    clip.xy += normal * side * width / resolution * clip.w;

    vProgress = progress;
    vSide = side;
    gl_Position = clip;
  }
`;

export const trailFragment = /* glsl */ `
  uniform vec3 color;
  uniform float head;
  uniform float base;
  uniform float trail;
  uniform float trailLength;
  uniform float fade;

  varying float vProgress;
  varying float vSide;

  void main() {
    // 0 right behind the planet, growing back along the orbit
    float behind = fract(head - vProgress);
    // just in front of the planet `behind` is close to 1, so the trail starts with a clean edge
    float glow = pow(1.0 - clamp(behind / trailLength, 0.0, 1.0), 2.4) * trail;

    float edge = 1.0 - abs(vSide);
    float light = (base + glow) * edge * edge * fade;
    gl_FragColor = vec4(color * light, 1.0);
  }
`;
