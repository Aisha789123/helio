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

    // the trail grows in from the moment the view starts, with a soft end
    float born = smoothstep(0.0, 0.5, then);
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

// The Sun's own trail: a soft ribbon behind it that always faces the camera.
// along runs from 0 at the Sun to 1 at the far end, side from -1 to 1 across.
export const sunTrailVertex = /* glsl */ `
  attribute float along;
  attribute float side;

  uniform vec3 direction;
  uniform float trailLength;
  uniform float width;

  varying float vAlong;
  varying float vSide;

  void main() {
    vec4 world = modelMatrix * vec4(-direction * along * trailLength, 1.0);
    vec3 view = normalize(cameraPosition - world.xyz);
    vec3 across = normalize(cross(direction, view));
    world.xyz += across * side * width * mix(1.0, 0.4, along);

    vAlong = along;
    vSide = side;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

export const sunTrailFragment = /* glsl */ `
  uniform vec3 color;
  uniform float opacity;

  varying float vAlong;
  varying float vSide;

  void main() {
    // a wide soft glow with a thin brighter core, fading out towards the end
    float glow = exp(-vSide * vSide * 5.0) * 0.45 + exp(-vSide * vSide * 60.0) * 0.6;
    float fade = pow(clamp(1.0 - vAlong, 0.0, 1.0), 1.4);
    gl_FragColor = vec4(color * glow * fade * opacity, 1.0);
  }
`;
