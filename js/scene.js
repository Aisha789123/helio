import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { loadTexture, makeGlowTexture } from './textures.js';
import { sceneRadius } from './data/planets.js';
import { fovFor } from './camera.js';

export function createScene(canvas) {
  const pixelRatio = Math.min(window.devicePixelRatio, 2);
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  renderer.setPixelRatio(pixelRatio);
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#05060c');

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
    samples: pixelRatio > 1 ? 2 : 4,
  });
  const composer = new EffectComposer(renderer, target);
  composer.setPixelRatio(pixelRatio);
  composer.setSize(window.innerWidth, window.innerHeight);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), 0.55, 0.35, 1.0);
  // run the blur at CSS-pixel resolution; on phones that halves the work
  const setBloomSize = bloom.setSize.bind(bloom);
  bloom.setSize = (width, height) => setBloomSize(width / pixelRatio, height / pixelRatio);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  const sky = createSky();
  scene.add(sky.group);

  const sun = createSun();
  scene.add(sun.group);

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
    sun.update(elapsed);
  }

  function render() {
    composer.render();
  }

  return { renderer, scene, camera, sun, sky, resize, update, render };
}

function createSky() {
  const group = new THREE.Group();

  // Milky Way photo on the inside of a huge sphere
  const milkyWay = new THREE.Mesh(
    new THREE.SphereGeometry(4000, 48, 24),
    new THREE.MeshBasicMaterial({
      map: loadTexture('2k_stars_milky_way.jpg', { base: '#05060c', accent: '#1a1c2a', noise: 0.6 }),
      side: THREE.BackSide,
      color: new THREE.Color(0.55, 0.55, 0.6),
      depthWrite: false,
    })
  );
  // the sky always draws first, behind everything else
  milkyWay.renderOrder = -2;
  // tilt it so the band crosses the scene at an angle, like it does in the real sky
  milkyWay.rotation.set(THREE.MathUtils.degToRad(60), 0, THREE.MathUtils.degToRad(-20));
  group.add(milkyWay);

  // A layer of brighter stars in front of the photo, with a slow twinkle
  const count = 2600;
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const sizes = new Float32Array(count);
  const phases = new Float32Array(count);
  const tints = [new THREE.Color('#ffffff'), new THREE.Color('#ffe9d1'), new THREE.Color('#d8e2ff'), new THREE.Color('#fff4e8')];

  for (let i = 0; i < count; i++) {
    const dir = new THREE.Vector3().randomDirection();
    const radius = 2600 + Math.random() * 900;
    positions.set([dir.x * radius, dir.y * radius, dir.z * radius], i * 3);
    const tint = tints[Math.floor(Math.random() * tints.length)];
    colors.set([tint.r, tint.g, tint.b], i * 3);
    // most stars are faint, a few are bright
    sizes[i] = 0.6 + Math.pow(Math.random(), 6) * 3.2;
    phases[i] = Math.random() * Math.PI * 2;
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.setAttribute('size', new THREE.BufferAttribute(sizes, 1));
  geometry.setAttribute('phase', new THREE.BufferAttribute(phases, 1));

  const material = new THREE.ShaderMaterial({
    uniforms: {
      time: { value: 0 },
      pixelRatio: { value: Math.min(window.devicePixelRatio, 2) },
      opacity: { value: 1 },
    },
    vertexShader: /* glsl */ `
      attribute float size;
      attribute float phase;
      uniform float time;
      uniform float pixelRatio;
      varying vec3 vColor;
      varying float vTwinkle;
      void main() {
        vColor = color;
        vTwinkle = 0.75 + 0.25 * sin(time * 1.3 + phase);
        gl_PointSize = size * pixelRatio * 1.6;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float opacity;
      varying vec3 vColor;
      varying float vTwinkle;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        float alpha = smoothstep(0.5, 0.0, d);
        gl_FragColor = vec4(vColor, alpha * vTwinkle * opacity);
      }
    `,
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  const stars = new THREE.Points(geometry, material);
  stars.renderOrder = -1;
  group.add(stars);

  return {
    group,
    stars,
    milkyWay,
    update(elapsed) {
      material.uniforms.time.value = elapsed;
    },
  };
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
    sprite.scale.setScalar(radius * (i ? 9 : 11));
    group.add(sprite);
    return sprite;
  });

  group.add(outerGlow, innerGlow);

  let glowAmount = 1;

  return {
    group,
    surface,
    radius,
    setGlow(amount) {
      glowAmount = amount;
    },
    update(elapsed) {
      surfaceMaterial.uniforms.time.value = elapsed;
      surfaceMaterial.uniforms.brightness.value = 0.35 + 0.65 * glowAmount;
      // a very slow breathing in the corona
      const pulse = 1 + Math.sin(elapsed * 0.6) * 0.025;
      innerGlow.scale.setScalar(radius * 5 * pulse * (0.6 + 0.4 * glowAmount));
      innerGlow.material.opacity = 0.75 * glowAmount;
      outerGlow.scale.setScalar(radius * 13 * (0.5 + 0.5 * glowAmount));
      outerGlow.material.opacity = 0.24 * glowAmount;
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
