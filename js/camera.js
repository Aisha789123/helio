import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

export function createCameraRig(camera, domElement) {
  const controls = new OrbitControls(camera, domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.06;
  controls.rotateSpeed = 0.55;
  controls.zoomSpeed = 0.8;
  controls.enablePan = false;
  controls.minDistance = 14;
  controls.maxDistance = 1400;
  controls.target.set(0, 0, 0);

  function update() {
    controls.update();
  }

  return { controls, update };
}

// How far away the camera needs to be so a circle of `radius`
// fits on screen, on both narrow phones and wide desktops.
export function overviewDistance(camera, radius) {
  const vFov = THREE.MathUtils.degToRad(camera.fov);
  const hFov = 2 * Math.atan(Math.tan(vFov / 2) * camera.aspect);
  const fov = Math.min(vFov, hFov);
  return radius / Math.tan(fov / 2);
}
