// Trails for the "Through the galaxy" view. The Sun stays at the centre and
// moves along `direction`; everything it leaves behind drifts the other way.
// Each particle is a moment in the past (`age` seconds ago). The shader works
// out where its planet was at that moment, so the whole trail is computed on the GPU.

export const galaxyVertex = /* glsl */ `
  attribute float age;
  attribute float body; // 0-7 for the planets, 8 for the Sun
  attribute vec3 jitter;
  attribute float sparkle;

  uniform float time;
  uniform float ramp;
  uniform float speed;
  uniform float maxAge;
  uniform float spread;
  uniform vec3 direction;
  uniform float radius[9];
  uniform float startAngle[9];
  uniform float turnRate[9];
  uniform vec3 colors[9];
  uniform float sizes[9];
  uniform float pixelScale;
  uniform float pixelRatio;

  varying vec3 vColor;
  varying float vLight;

  // how far things have moved by time t, while the speed eases up from zero over 'ramp' seconds
  float travelled(float t) {
    t = max(t, 0.0);
    return t < ramp ? t * t / (2.0 * ramp) : t - ramp * 0.5;
  }

  void main() {
    int i = int(body + 0.5);
    float then = time - age;
    float past = travelled(then);

    float angle = startAngle[i] + turnRate[i] * past;
    vec3 orbit = vec3(cos(angle), 0.0, -sin(angle)) * radius[i];
    // older particles have drifted a little away from the line
    vec3 drift = jitter * age * spread;
    vec3 place = orbit - direction * speed * (travelled(time) - past) + drift;

    vec4 mvPosition = modelViewMatrix * vec4(place, 1.0);
    float life = clamp(1.0 - age / maxAge, 0.0, 1.0);
    float pixels = sizes[i] * mix(0.35, 1.0, life * life) * pixelScale / -mvPosition.z;
    gl_PointSize = clamp(pixels, 1.0, 14.0) * pixelRatio;

    float born = then > 0.0 ? 1.0 : 0.0;
    vLight = pow(life, 1.7) * born * (0.55 + 0.45 * sparkle) * min(pixels, 1.0);
    vColor = colors[i];
    gl_Position = projectionMatrix * mvPosition;
  }
`;

export const galaxyFragment = /* glsl */ `
  uniform float opacity;

  varying vec3 vColor;
  varying float vLight;

  void main() {
    float d = length(gl_PointCoord - 0.5) * 2.0;
    float glow = exp(-d * d * 4.0) * (1.0 - smoothstep(0.7, 1.0, d));
    gl_FragColor = vec4(vColor * glow * vLight * opacity, 1.0);
  }
`;
