// Background sky: a soft nebula and layers of stars.
// The nebula is drawn once into a texture when the page loads (it's a lot of
// noise per pixel), and the sky sphere just reads that texture every frame.

const noise = /* glsl */ `
  float hash(vec3 p) {
    p = fract(p * 0.3183099 + 0.1);
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }

  float noise(vec3 x) {
    vec3 i = floor(x);
    vec3 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x), mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y),
      mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x), mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y),
      f.z
    );
  }

  float fbm(vec3 p) {
    float value = 0.0;
    float amount = 0.5;
    for (int i = 0; i < 6; i++) {
      value += amount * noise(p);
      p = p * 2.03 + vec3(1.7, 9.2, 3.1);
      amount *= 0.5;
    }
    return value;
  }
`;

export const bakeVertex = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

// Uses the same uv layout as THREE.SphereGeometry, so the texture wraps the sky sphere without a seam
export const nebulaFragment = /* glsl */ `
  uniform vec3 bandNormal;
  varying vec2 vUv;

  ${noise}

  void main() {
    float phi = vUv.x * 6.2831853;
    float theta = (1.0 - vUv.y) * 3.1415927;
    vec3 dir = vec3(-cos(phi) * sin(theta), cos(theta), sin(phi) * sin(theta));

    // a wide band across the sky, like the plane of the Milky Way
    float height = dot(dir, bandNormal);
    float band = exp(-height * height * 7.0);

    // warped noise gives the clouds their soft, folded shapes
    vec3 p = dir * 1.8;
    vec3 warp = vec3(fbm(p + 4.0), fbm(p + 11.3), fbm(p + 23.1));
    float blue = smoothstep(0.42, 0.85, fbm(p * 1.3 + warp * 1.6));
    float violet = smoothstep(0.48, 0.88, fbm(p * 1.1 + warp * 2.0 + 31.0));
    float warm = smoothstep(0.58, 0.9, fbm(p * 1.7 + warp * 1.4 + 57.0));

    vec3 color = vec3(0.0);
    color += vec3(0.10, 0.22, 0.62) * blue * (0.35 + 0.65 * band);
    color += vec3(0.38, 0.16, 0.62) * violet * (0.25 + 0.75 * band);
    color += vec3(0.75, 0.26, 0.12) * warm * band;

    // the faint glow of countless stars along the band, cut by darker dust lanes
    float dust = smoothstep(0.45, 0.75, fbm(dir * 4.5 + warp));
    color += vec3(0.55, 0.5, 0.48) * band * band * 0.22 * (1.0 - dust * 0.8);
    color *= 1.0 - dust * band * 0.55;

    gl_FragColor = vec4(color * 0.06, 1.0);
  }
`;

export const skyVertex = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

export const skyFragment = /* glsl */ `
  uniform sampler2D map;
  uniform float strength;
  varying vec2 vUv;

  void main() {
    vec3 color = texture2D(map, vUv).rgb * strength;
    // a touch of noise hides the banding in such dark gradients
    float grain = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
    color += grain * 0.0016;
    gl_FragColor = vec4(max(color, 0.0), 1.0);
  }
`;

export const starVertex = /* glsl */ `
  attribute float size;
  attribute float phase;
  attribute vec3 tint;

  uniform float time;
  uniform float pixelRatio;
  uniform float twinkle;

  varying vec3 vColor;
  varying float vLight;

  void main() {
    vColor = tint;
    // each star breathes at its own slow pace
    vLight = 1.0 - twinkle + twinkle * sin(time * (0.5 + fract(phase) * 0.8) + phase);
    gl_PointSize = size * pixelRatio;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

export const starFragment = /* glsl */ `
  uniform float brightness;
  uniform float halo;

  varying vec3 vColor;
  varying float vLight;

  void main() {
    float d = length(gl_PointCoord - 0.5) * 2.0;
    // a sharp core with a soft halo around it
    float core = exp(-d * d * 6.0);
    float glow = exp(-d * d * 2.5) * halo;
    float light = (core + glow) * smoothstep(1.0, 0.7, d);
    gl_FragColor = vec4(vColor * light * brightness * vLight, 1.0);
  }
`;
