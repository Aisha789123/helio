// The Sun: a slowly boiling surface and a soft corona around it.
// Colours go well above 1.0 on purpose, so the bloom pass picks them up.

import { noise } from './noise.js';

export const sunVertex = /* glsl */ `
  varying vec3 vSurface;
  varying vec3 vNormal;
  varying vec3 vViewDir;

  void main() {
    // the noise is looked up on the sphere itself, so it turns with the Sun
    vSurface = normalize(position);
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vNormal = normalize(mat3(modelMatrix) * normal);
    vViewDir = normalize(cameraPosition - worldPos.xyz);
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

export const sunFragment = /* glsl */ `
  uniform float time;
  uniform float brightness;

  varying vec3 vSurface;
  varying vec3 vNormal;
  varying vec3 vViewDir;

  ${noise}

  void main() {
    vec3 p = vSurface;
    // large slow patches, with small granules on top that churn a little faster
    float patches = fbm(p * 3.0 + vec3(0.0, time * 0.02, time * 0.015));
    float granules = noise(p * 26.0 + vec3(time * 0.12, 0.0, -time * 0.09));
    granules = 1.0 - abs(granules * 2.0 - 1.0);
    float heat = clamp(patches * 0.7 + granules * 0.35, 0.0, 1.0);

    vec3 color = mix(vec3(1.0, 0.5, 0.16), vec3(1.0, 0.82, 0.5), heat);

    // hot white middle, darker and redder towards the edge of the disc
    float facing = max(dot(normalize(vNormal), normalize(vViewDir)), 0.0);
    color = mix(color, vec3(1.0, 0.96, 0.86), pow(facing, 2.0) * 0.55);
    color *= mix(0.3, 1.0, pow(facing, 0.6));

    // only the middle of the disc goes past the bloom threshold, so the edge stays round and sharp
    gl_FragColor = vec4(color * 1.6 * brightness, 1.0);
  }
`;

export const coronaVertex = /* glsl */ `
  varying vec2 vPoint;
  void main() {
    vPoint = uv * 2.0 - 1.0;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

export const coronaFragment = /* glsl */ `
  uniform float time;
  uniform float extent;
  uniform float strength;

  varying vec2 vPoint;

  ${noise}

  void main() {
    // distance from the middle, measured in Sun radii
    float r = length(vPoint) * extent;
    float above = max(r - 1.0, 0.0);

    // a tight glow hugging the disc, and a faint wider one that is gone well before the planets
    float inner = exp(-above * 5.5) * 0.85;
    float outer = exp(-above * 1.8) * 0.07;

    // faint streamers that drift very slowly
    float angle = atan(vPoint.y, vPoint.x);
    vec3 q = vec3(cos(angle) * 2.5, sin(angle) * 2.5, time * 0.03);
    float streamers = 0.75 + 0.5 * fbm(q + above * 0.35);

    float light = (inner + outer * streamers) * (1.0 - smoothstep(extent * 0.6, extent, r));
    vec3 color = mix(vec3(1.0, 0.62, 0.32), vec3(1.0, 0.9, 0.75), inner);
    gl_FragColor = vec4(color * light * strength, 1.0);
  }
`;
