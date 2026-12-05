// Planets, their atmospheres and rings. All light comes from `sunPosition`.
// A very small blue-grey fill keeps the night side from turning into a black hole.

export const planetVertex = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vNormal;
  varying vec3 vWorldPos;

  void main() {
    vUv = uv;
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vWorldPos = worldPos.xyz;
    vNormal = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

// Define EARTH to add city lights, clouds and a glint on the oceans
export const planetFragment = /* glsl */ `
  uniform sampler2D map;
  uniform vec3 sunPosition;
  uniform vec3 atmosphereColor;
  uniform float rimStrength;
  uniform float fill;

  #ifdef EARTH
    uniform sampler2D nightMap;
    uniform sampler2D cloudMap;
    uniform float cloudOffset;
  #endif

  varying vec2 vUv;
  varying vec3 vNormal;
  varying vec3 vWorldPos;

  void main() {
    vec3 n = normalize(vNormal);
    vec3 toSun = normalize(sunPosition - vWorldPos);
    vec3 toCamera = normalize(cameraPosition - vWorldPos);
    float sunAngle = dot(n, toSun);
    // a slightly soft terminator, like light bending through a thin haze
    float diffuse = clamp((sunAngle + 0.05) / 1.05, 0.0, 1.0);

    vec3 albedo = texture2D(map, vUv).rgb;

    #ifdef EARTH
      float clouds = texture2D(cloudMap, vUv + vec2(cloudOffset, 0.0)).r;
      vec3 night = texture2D(nightMap, vUv).rgb;
      // oceans are the dark blue parts of the day map
      float water = 1.0 - smoothstep(0.0, 0.05, albedo.r - albedo.b * 0.6);
      albedo = mix(albedo, vec3(0.92), clouds * 0.92);
    #endif

    float facing = max(dot(n, toCamera), 0.0);
    float fresnel = pow(1.0 - facing, 3.0);

    vec3 color = albedo * diffuse * 1.05;
    color += albedo * vec3(0.55, 0.62, 0.8) * fill;

    #ifdef EARTH
      vec3 halfway = normalize(toSun + toCamera);
      color += pow(max(dot(n, halfway), 0.0), 60.0) * water * (1.0 - clouds) * diffuse * 0.25;
      float dark = 1.0 - smoothstep(-0.15, 0.12, sunAngle);
      color += night * vec3(1.0, 0.78, 0.5) * dark * (1.0 - clouds * 0.75) * 1.4;
    #endif

    // the atmosphere shows as a glowing rim, strongest where the sun lights it
    float rimLight = smoothstep(-0.25, 0.6, sunAngle);
    color = mix(color, atmosphereColor * diffuse, fresnel * rimStrength * 0.35);
    color += atmosphereColor * fresnel * rimStrength * (rimLight * 0.75 + 0.04);

    gl_FragColor = vec4(color, 1.0);
  }
`;

// A shell slightly larger than the planet. Each pixel works out how close the
// view ray passes to the planet, so the haze is brightest right at the edge.
export const atmosphereVertex = /* glsl */ `
  varying vec3 vWorldPos;
  varying vec3 vCenter;

  void main() {
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vWorldPos = worldPos.xyz;
    vCenter = (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

export const atmosphereFragment = /* glsl */ `
  uniform vec3 sunPosition;
  uniform vec3 atmosphereColor;
  uniform float planetRadius;
  uniform float shellRadius;
  uniform float strength;

  varying vec3 vWorldPos;
  varying vec3 vCenter;

  void main() {
    vec3 ray = normalize(vWorldPos - cameraPosition);
    vec3 closest = cameraPosition + ray * dot(vCenter - cameraPosition, ray);
    vec3 offset = closest - vCenter;
    float height = (length(offset) - planetRadius) / (shellRadius - planetRadius);
    float haze = pow(clamp(1.0 - height, 0.0, 1.0), 2.4);

    vec3 toSun = normalize(sunPosition - vCenter);
    float lit = smoothstep(-0.35, 0.55, dot(normalize(offset), toSun));
    vec3 color = atmosphereColor * haze * (lit + 0.03) * strength;
    gl_FragColor = vec4(color, 1.0);
  }
`;

export const ringVertex = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vWorldPos;
  varying vec3 vNormal;

  void main() {
    vUv = uv;
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vWorldPos = worldPos.xyz;
    vNormal = normalize(mat3(modelMatrix) * vec3(0.0, 0.0, 1.0));
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

// Rings are lit from the sun, darker in the planet's shadow, and dimmer when
// we look at the side the sun doesn't reach (light only filters through).
export const ringFragment = /* glsl */ `
  uniform sampler2D map;
  uniform vec3 sunPosition;
  uniform vec3 planetPos;
  uniform float planetRadius;
  uniform float opacity;
  uniform vec3 tint;

  varying vec2 vUv;
  varying vec3 vWorldPos;
  varying vec3 vNormal;

  void main() {
    vec4 tex = texture2D(map, vUv);
    vec3 toSun = normalize(sunPosition - vWorldPos);
    vec3 toCamera = normalize(cameraPosition - vWorldPos);

    vec3 toPlanet = planetPos - vWorldPos;
    float along = dot(toPlanet, toSun);
    float miss = length(toPlanet - toSun * along);
    float shadow = along > 0.0 ? smoothstep(planetRadius * 0.92, planetRadius * 1.04, miss) : 1.0;

    float sunSide = dot(vNormal, toSun);
    float viewSide = dot(vNormal, toCamera);
    float sameSide = sunSide * viewSide > 0.0 ? 1.0 : 0.45;
    // light falls on the rings at a low angle, but the ice still scatters plenty of it
    float light = (0.35 + 0.65 * sqrt(abs(sunSide))) * sameSide;

    vec3 color = tex.rgb * tint * (0.03 + light * shadow);
    gl_FragColor = vec4(color, tex.a * opacity);
  }
`;
