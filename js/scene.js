import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { loadTexture, makeGlowTexture } from './textures.js';
import { sceneRadius } from './data/planets.js';
import { fovFor } from './camera.js';
import { bakeVertex, nebulaFragment, skyVertex, skyFragment, starVertex, starFragment } from './shaders/sky.js';

export function createScene(canvas) {
  const pixelRatio = Math.min(window.devicePixelRatio, 2);
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  renderer.setPixelRatio(pixelRatio);
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#040509');

  const aspect = window.innerWidth / window.innerHeight;
  const camera = new THREE.PerspectiveCamera(fovFor(aspect), aspect, 0.05, 8000);
  camera.position.set(0, 120, 260);

  // All light comes from the sun. A tiny bit of ambient keeps the night side from being pure black.
  const sunLight = new THREE.PointLight('#fff4e6', 3.2, 0, 0);
  scene.add(sunLight);
  scene.add(new THREE.AmbientLight('#8c96b8', 0.045));

  // Bloom makes the sun glow. Only very bright pixels (the sun, a few stars) pass the threshold.
  // The render target keeps multisampling, so edges and orbit lines stay smooth.
  const target = new THREE.WebGLRenderTarget(window.innerWidth * pixelRatio, window.innerHeight * pixelRatio, {
    type: THREE.HalfFloatType,
    samples: 2,
  });
  const composer = new EffectComposer(renderer, target);
  composer.setPixelRatio(pixelRatio);
  composer.setSize(window.innerWidth, window.innerHeight);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), 0.55, 0.35, 1.0);
  // the glow is soft anyway, so the blur runs at half the screen's CSS size
  const setBloomSize = bloom.setSize.bind(bloom);
  bloom.setSize = (width, height) => setBloomSize(width / pixelRatio / 2, height / pixelRatio / 2);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  const sky = createSky(renderer);
  scene.add(sky.group);

  // everything that belongs to the solar system, so it can be hidden as a whole
  const system = new THREE.Group();
  scene.add(system);

  const sun = createSun();
  system.add(sun.group);

  function resize() {
    const width = window.innerWidth;
    const height = window.innerHeight;
    renderer.setSize(width, height);
    composer.setSize(width, height);
    camera.aspect = width / height;
    camera.fov = fovFor(camera.aspect);
    camera.updateProjectionMatrix();
  }

  function update(elapsed) {
    sky.update(elapsed);
    sun.update(elapsed, camera);
  }

  function render() {
    composer.render();
  }

  return { renderer, scene, camera, system, sun, sky, resize, update, render };
}

// Tilt of the bright band across the sky. The densest stars follow it too.
const BAND_NORMAL = new THREE.Vector3(0.42, 0.78, -0.46).normalize();

function createSky(renderer) {
  const group = new THREE.Group();

  const nebula = new THREE.Mesh(
    new THREE.SphereGeometry(4000, 64, 32),
    new THREE.ShaderMaterial({
      uniforms: {
        map: { value: bakeNebula(renderer) },
        strength: { value: 1 },
      },
      vertexShader: skyVertex,
      fragmentShader: skyFragment,
      side: THREE.BackSide,
      depthWrite: false,
    })
  );
  // the sky always draws first, behind everything else
  nebula.renderOrder = -2;
  group.add(nebula);

  // Three layers of stars: lots of faint ones, some medium, a few bright ones
  const small = window.innerWidth < 760;
  const layers = [
    makeStarLayer({ count: small ? 3200 : 5000, size: [1.4, 2.4], brightness: 0.45, twinkle: 0.1, halo: 0, inBand: 0.45 }),
    makeStarLayer({ count: small ? 700 : 1100, size: [2.4, 3.6], brightness: 0.6, twinkle: 0.16, halo: 0.12, inBand: 0.3 }),
    makeStarLayer({ count: 110, size: [3.6, 6.0], brightness: 0.9, twinkle: 0.2, halo: 0.22, inBand: 0.2 }),
  ];
  layers.forEach((layer) => group.add(layer.points));

  return {
    group,
    update(elapsed) {
      layers.forEach((layer) => (layer.uniforms.time.value = elapsed));
    },
  };
}

// Draws the nebula into a texture once. Half floats keep the very dark gradients smooth.
function bakeNebula(renderer) {
  const width = window.innerWidth < 760 ? 1024 : 2048;
  const target = new THREE.WebGLRenderTarget(width, width / 2, {
    type: THREE.HalfFloatType,
    depthBuffer: false,
    generateMipmaps: false,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
  });

  const quad = new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2),
    new THREE.ShaderMaterial({
      uniforms: { bandNormal: { value: BAND_NORMAL } },
      vertexShader: bakeVertex,
      fragmentShader: nebulaFragment,
      depthTest: false,
      depthWrite: false,
    })
  );
  const bakeScene = new THREE.Scene();
  bakeScene.add(quad);

  renderer.setRenderTarget(target);
  renderer.render(bakeScene, new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1));
  renderer.setRenderTarget(null);
  quad.geometry.dispose();
  quad.material.dispose();
  return target.texture;
}

function makeStarLayer({ count, size, brightness, twinkle, halo, inBand }) {
  const positions = new Float32Array(count * 3);
  const tints = new Float32Array(count * 3);
  const sizes = new Float32Array(count);
  const phases = new Float32Array(count);
  // mostly white, some pale blue, some warm yellow
  const palette = ['#ffffff', '#ffffff', '#dce6ff', '#c8d8ff', '#fff2d6', '#ffe2b0'].map((c) => new THREE.Color(c));
  const dir = new THREE.Vector3();

  for (let i = 0; i < count; i++) {
    dir.randomDirection();
    // pull some of the stars towards the band
    if (Math.random() < inBand) {
      dir.addScaledVector(BAND_NORMAL, -dir.dot(BAND_NORMAL) * (0.75 + Math.random() * 0.2)).normalize();
    }
    const radius = 2600 + Math.random() * 900;
    positions.set([dir.x * radius, dir.y * radius, dir.z * radius], i * 3);
    const tint = palette[Math.floor(Math.random() * palette.length)];
    const shade = 0.55 + Math.random() * 0.45;
    tints.set([tint.r * shade, tint.g * shade, tint.b * shade], i * 3);
    sizes[i] = size[0] + Math.pow(Math.random(), 2) * (size[1] - size[0]);
    phases[i] = Math.random() * Math.PI * 2;
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('tint', new THREE.BufferAttribute(tints, 3));
  geometry.setAttribute('size', new THREE.BufferAttribute(sizes, 1));
  geometry.setAttribute('phase', new THREE.BufferAttribute(phases, 1));

  const uniforms = {
    time: { value: 0 },
    pixelRatio: { value: Math.min(window.devicePixelRatio, 2) },
    brightness: { value: brightness },
    twinkle: { value: twinkle },
    halo: { value: halo },
  };

  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: starVertex,
    fragmentShader: starFragment,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  const points = new THREE.Points(geometry, material);
  points.renderOrder = -1;
  points.frustumCulled = false;
  return { points, uniforms };
}

function createSun() {
  const radius = sceneRadius.sun;
  const group = new THREE.Group();

  const surfaceMaterial = new THREE.ShaderMaterial({
    uniforms: {
      map: { value: loadTexture('2k_sun.jpg', { base: '#ffb347', accent: '#ff7a1a', noise: 1 }) },
      time: { value: 0 },
      brightness: { value: 1 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      void main() {
        vUv = uv;
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vNormal = normalize(mat3(modelMatrix) * normal);
        vViewDir = normalize(cameraPosition - worldPos.xyz);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D map;
      uniform float time;
      uniform float brightness;
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      void main() {
        // two copies of the texture drifting against each other
        // give the surface a slow, boiling look
        vec2 warp = vec2(sin(vUv.y * 36.0 + time * 0.5), cos(vUv.x * 28.0 + time * 0.4)) * 0.0022;
        vec3 a = texture2D(map, vUv + warp + vec2(time * 0.0016, 0.0)).rgb;
        vec3 b = texture2D(map, vUv * 1.0 - warp + vec2(-time * 0.0011, 0.0)).rgb;
        vec3 color = mix(a, b, 0.5 + 0.5 * sin(time * 0.3));

        // limb darkening: edges of the disc look darker and redder
        float mu = max(dot(normalize(vNormal), normalize(vViewDir)), 0.0);
        color *= mix(vec3(0.85, 0.42, 0.18), vec3(1.0), pow(mu, 0.45));

        gl_FragColor = vec4(color * 1.75 * brightness, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });

  const surface = new THREE.Mesh(new THREE.SphereGeometry(radius, 64, 32), surfaceMaterial);
  group.add(surface);

  // Glow made of two additive sprites: a tight bright one and a wide soft one
  const innerGlow = new THREE.Sprite(new THREE.SpriteMaterial({
    map: makeGlowTexture([
      [0, 'rgba(255, 244, 225, 1)'],
      [0.4, 'rgba(255, 226, 180, 0.95)'],
      [0.48, 'rgba(255, 190, 120, 0.42)'],
      [0.65, 'rgba(255, 145, 80, 0.12)'],
      [1, 'rgba(255, 120, 60, 0)'],
    ]),
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    transparent: true,
  }));
  innerGlow.scale.setScalar(radius * 5);

  const outerGlow = new THREE.Sprite(new THREE.SpriteMaterial({
    map: makeGlowTexture([
      [0, 'rgba(255, 180, 110, 0.7)'],
      [0.15, 'rgba(255, 150, 90, 0.3)'],
      [0.4, 'rgba(255, 122, 69, 0.07)'],
      [1, 'rgba(255, 122, 69, 0)'],
    ]),
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    transparent: true,
    opacity: 0.8,
  }));
  outerGlow.scale.setScalar(radius * 13);

  // Faint light rays, two layers turning slowly in opposite directions
  const rays = [0, 1].map((i) => {
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
      map: makeRaysTexture(i ? 22 : 15, i * 7),
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      transparent: true,
      opacity: 0.22,
    }));
    sprite.userData.size = radius * (i ? 9 : 11);
    group.add(sprite);
    return sprite;
  });

  group.add(outerGlow, innerGlow);

  // The glow sprites are pushed far behind the sun (and scaled up to look the same),
  // so they light up empty space but never wash over a planet on the far side.
  const PUSH_BACK = 600;
  const toCamera = new THREE.Vector3();
  function placeBehindSun(sprite, size, camera) {
    toCamera.copy(camera.position);
    const distance = Math.max(toCamera.length(), 1);
    sprite.position.copy(toCamera).multiplyScalar(-PUSH_BACK / distance);
    sprite.scale.setScalar(size * (distance + PUSH_BACK) / distance);
  }

  let glowAmount = 1;

  return {
    group,
    surface,
    radius,
    setGlow(amount) {
      glowAmount = amount;
    },
    update(elapsed, camera) {
      surfaceMaterial.uniforms.time.value = elapsed;
      surfaceMaterial.uniforms.brightness.value = 0.35 + 0.65 * glowAmount;
      // a very slow breathing in the corona
      const pulse = 1 + Math.sin(elapsed * 0.6) * 0.025;
      placeBehindSun(innerGlow, radius * 5 * pulse * (0.6 + 0.4 * glowAmount), camera);
      innerGlow.material.opacity = 0.75 * glowAmount;
      placeBehindSun(outerGlow, radius * 13 * (0.5 + 0.5 * glowAmount), camera);
      outerGlow.material.opacity = 0.24 * glowAmount;
      rays.forEach((sprite) => placeBehindSun(sprite, sprite.userData.size, camera));
      surface.rotation.y = elapsed * 0.01;
      rays[0].material.rotation = elapsed * 0.012;
      rays[1].material.rotation = -elapsed * 0.008;
      rays[0].material.opacity = (0.075 + Math.sin(elapsed * 0.4) * 0.015) * glowAmount;
      rays[1].material.opacity = (0.06 + Math.sin(elapsed * 0.3 + 1) * 0.015) * glowAmount;
    },
  };
}

// Thin soft streaks from the centre, drawn once on a canvas
function makeRaysTexture(count, seed) {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.translate(size / 2, size / 2);
  ctx.globalCompositeOperation = 'lighter';

  // simple repeatable random numbers, so the rays look the same every visit
  let n = seed + 1;
  const random = () => ((n = (n * 16807) % 2147483647) / 2147483647);

  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2 + random() * 0.3;
    const length = size * (0.28 + random() * 0.2);
    const width = 2 + random() * 5;
    const gradient = ctx.createLinearGradient(0, 0, length, 0);
    gradient.addColorStop(0, 'rgba(255, 214, 160, 0.9)');
    gradient.addColorStop(0.35, 'rgba(255, 170, 100, 0.25)');
    gradient.addColorStop(1, 'rgba(255, 140, 80, 0)');
    ctx.save();
    ctx.rotate(angle);
    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.moveTo(0, -width);
    ctx.lineTo(length, 0);
    ctx.lineTo(0, width);
    ctx.fill();
    ctx.restore();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}
