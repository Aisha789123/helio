// Star streaks for the warp intro. Everything is worked out in camera space:
// each star sits in a lane around the view axis and slides towards the camera
// as `travel` grows, so nothing has to be updated per star on the CPU.

export const warpVertex = /* glsl */ `
  attribute vec2 lane;
  attribute float offset;
  attribute float shade;
  attribute vec3 tint;

  uniform float travel;
  uniform float stretch;
  uniform float depth;
  uniform float width;
  uniform vec2 resolution;

  varying float vAlong;
  varying float vSide;
  varying float vFade;
  varying vec3 vColor;

  vec2 toPixels(vec4 clip) {
    return clip.xy / clip.w * resolution * 0.5;
  }

  void main() {
    // how far in front of the camera this star is, looping round when it passes us
    float z = depth - mod(offset * depth + travel, depth) + 2.0;

    vec4 headClip = projectionMatrix * vec4(lane, -z, 1.0);
    vec4 tailClip = projectionMatrix * vec4(lane, -(z + stretch), 1.0);

    vec2 dir = toPixels(headClip) - toPixels(tailClip);
    float len = length(dir);
    dir = len > 0.001 ? dir / len : vec2(0.0, 1.0);
    vec2 normal = vec2(-dir.y, dir.x);

    // position.x is the side of the streak (-1 or 1), position.y is 0 at the head and 1 at the tail
    bool isTail = position.y > 0.5;
    vec4 clip = isTail ? tailClip : headClip;
    // grow the quad a little past both ends so a short streak is still a round dot
    vec2 shift = normal * position.x * width * 0.5 + dir * (isTail ? -1.0 : 1.0) * width * 0.5;
    clip.xy += shift / (resolution * 0.5) * clip.w;

    vAlong = position.y;
    vSide = position.x;
    // stars come out of the distance and fade just before they reach us
    vFade = (1.0 - smoothstep(depth * 0.55, depth, z)) * smoothstep(2.0, 24.0, z) * shade;
    vColor = tint;
    gl_Position = clip;
  }
`;

export const warpFragment = /* glsl */ `
  uniform float opacity;

  varying float vAlong;
  varying float vSide;
  varying float vFade;
  varying vec3 vColor;

  void main() {
    float across = 1.0 - smoothstep(0.0, 1.0, abs(vSide));
    float along = 1.0 - vAlong * 0.85;
    float light = across * across * along * vFade * opacity;
    gl_FragColor = vec4(vColor * light, 1.0);
  }
`;
