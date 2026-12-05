import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { sceneRadius } from './data/planets.js';
import { fovFor } from './camera.js';
import { sunVertex, sunFragment, coronaVertex, coronaFragment } from './shaders/sun.js';
import { bakeVertex, nebulaFragment, skyVertex, skyFragment, starVertex, starFragment } from './shaders/sky.js';

export function createScene(canvas) {
  const pixelRatio = Math.min(window.devicePixelRatio, 2);
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  renderer.setPixelRatio(pixelRatio);
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#040509');

  const aspect = window.innerWidth / window.innerHeight;
  const camera = new THREE.PerspectiveCamera(fovFor(aspect), aspect, 0.05, 8000);
  camera.position.set(0, 120, 260);

  // There are no three.js lights: the planet shaders light themselves from the Sun's position.

  // Bloom makes the sun glow. Only pixels well past white (the middle of the sun) pass the threshold.
  // The render target keeps multisampling, so edges and orbit lines stay smooth.
  const target = new THREE.WebGLRenderTarget(window.innerWidth * pixelRatio, window.innerHeight * pixelRatio, {
    type: THREE.HalfFloatType,
    samples: 2,
  });
  const composer = new EffectComposer(renderer, target);
  composer.setPixelRatio(pixelRatio);
  composer.setSize(window.innerWidth, window.innerHeight);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), 0.35, 0.2, 1.15);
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

  // Builds every shader up front, hidden objects too, so nothing stutters when it
  // first appears. It compiles for the composer's target, since that's where the
  // scene is drawn. A shader that fails is logged and its object gets a plain
  // material, so one broken effect doesn't take the whole site down.
  function compileAll() {
    const hidden = [];
    scene.traverse((object) => {
      if (!object.visible) hidden.push(object);
    });
    hidden.forEach((object) => (object.visible = true));
    renderer.setRenderTarget(composer.readBuffer);
    try {
      renderer.compile(scene, camera);
      scene.traverse((object) => {
        if (object.material && !shaderWorks(renderer, object.material)) {
          console.error(`The shader for "${describe(object)}" failed to compile, using a plain material instead`);
          object.material = fallbackMaterial(object.material);
        }
      });
    } finally {
      renderer.setRenderTarget(null);
      hidden.forEach((object) => (object.visible = false));
    }
  }

  return { renderer, scene, camera, system, sun, sky, resize, update, render, compileAll };
}

function shaderWorks(renderer, material) {
  const program = renderer.properties.get(material).currentProgram;
  if (!program) return true;
  // waits for the compile to finish and fills in program.diagnostics
  program.getUniforms();
  return program.diagnostics?.runnable !== false;
}

function describe(object) {
  return object.material.name || object.name || object.type;
}

// Textured things keep their texture, glow effects are simply left out
function fallbackMaterial(material) {
  const map = material.uniforms?.map?.value ?? null;
  const color = material.userData.fallbackColor;
  const fallback =
    !map && !color
      ? new THREE.MeshBasicMaterial({ visible: false })
      : new THREE.MeshBasicMaterial({
          map,
          color: color ?? '#ffffff',
          side: material.side,
          transparent: material.transparent,
          depthWrite: material.depthWrite,
        });
  // keep the old uniforms around: code that animates them every frame keeps working
  fallback.uniforms = material.uniforms;
  return fallback;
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
      time: { value: 0 },
      brightness: { value: 1 },
    },
    vertexShader: sunVertex,
    fragmentShader: sunFragment,
  });
  surfaceMaterial.name = 'sun';
  surfaceMaterial.userData.fallbackColor = '#ffe2b0';
  const surface = new THREE.Mesh(new THREE.SphereGeometry(radius, 64, 32), surfaceMaterial);
  group.add(surface);

  // The corona is a flat glow that always faces the camera. It's pushed far behind
  // the Sun (and scaled up to look the same), so it lights up empty space but never
  // washes over a planet that sits in front of it.
  const CORONA_EXTENT = 3.2; // in Sun radii
  const coronaMaterial = new THREE.ShaderMaterial({
    uniforms: {
      time: { value: 0 },
      extent: { value: CORONA_EXTENT },
      strength: { value: 1 },
    },
    vertexShader: coronaVertex,
    fragmentShader: coronaFragment,
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthWrite: false,
  });
  const corona = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), coronaMaterial);
  group.add(corona);

  const PUSH_BACK = 600;
  const toCamera = new THREE.Vector3();
  const sunPosition = new THREE.Vector3();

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
      coronaMaterial.uniforms.time.value = elapsed;
      coronaMaterial.uniforms.strength.value = 0.9 * glowAmount;

      group.getWorldPosition(sunPosition);
      toCamera.copy(camera.position).sub(sunPosition);
      const distance = Math.max(toCamera.length(), 1);
      corona.position.copy(toCamera).multiplyScalar(-PUSH_BACK / distance);
      corona.scale.setScalar(radius * CORONA_EXTENT * (distance + PUSH_BACK) / distance);
      corona.quaternion.copy(camera.quaternion);
      surface.rotation.y = elapsed * 0.01;
    },
  };
}
