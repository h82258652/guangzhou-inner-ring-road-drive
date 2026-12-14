import * as THREE from 'three';
import { expect, it } from 'vitest';
import { CameraRig } from '../src/core/CameraRig';
import { StaticGeometry } from '../src/world/StaticGeometry';

it('catches the edge of a thin instanced obstruction missed by a centre ray', () => {
  const world = new StaticGeometry();
  const group = new THREE.Group();
  group.position.x = -20;
  const posts = new THREE.InstancedMesh(new THREE.BoxGeometry(0.02, 2, 0.4), new THREE.MeshBasicMaterial(), 2);
  posts.setMatrixAt(0, new THREE.Matrix4().makeTranslation(7, 0, 0));
  posts.setMatrixAt(1, new THREE.Matrix4().makeTranslation(4.01, 0, 0.5));
  group.add(posts);
  world.add(group);
  const from = new THREE.Vector3(-20, 0, 0);
  const to = new THREE.Vector3(-10, 0, 0);
  expect(world.sweep(from, to, 0.5)).toBeCloseTo(3.6, 3);
  expect(world.sweep(from, to, 0.1)).toBeCloseTo(6.89, 3);
});

it('pulls the chase camera ahead of a wall immediately and returns smoothly when clear', () => {
  const cam = new THREE.PerspectiveCamera(60, 2, 0.3, 200);
  const rig = new CameraRig(cam);
  const car = new THREE.Group();
  const wall = new THREE.Mesh(new THREE.BoxGeometry(0.1, 6, 20));
  wall.position.x = -4;
  rig.obstacles.add(wall);
  const tick = () => rig.update(1 / 60, car, car, 0, false);
  tick();
  expect(cam.position.x).toBeGreaterThan(-3.5);
  expect(cam.position.x).toBeLessThan(-3);
  wall.visible = false;
  const blocked = cam.position.x;
  tick();
  expect(cam.position.x).toBeLessThan(blocked);
  expect(cam.position.x).toBeGreaterThan(-4);
  for (let i = 0; i < 120; i++) tick();
  expect(cam.position.x).toBeCloseTo(-7.2, 2);
});

it('stays in front of a following bus, but ignores a bus on the upper deck', () => {
  const rig = new CameraRig(new THREE.PerspectiveCamera(60, 2, 0.3, 200));
  const car = new THREE.Group();
  car.rotation.y = -Math.PI / 2;
  const bus = { x: 0, y: 8, z: -10, heading: Math.PI / 2, len: 12, width: 2.5, height: 3.15 };
  rig.update(1 / 60, car, car, 0, false, [bus]);
  expect(rig.camera.position.z).toBeCloseTo(-7.2);
  bus.y = 0;
  rig.update(1 / 60, car, car, 0, false, [bus]);
  expect(rig.camera.position.z).toBeGreaterThan(-3.5);
});

it('keeps the cockpit view attached to the moving driver even at low frame rates', () => {
  const rig = new CameraRig(new THREE.PerspectiveCamera());
  const car = new THREE.Group();
  rig.mode = 'cockpit';
  rig.update(0.05, car, car, 65, false);
  car.position.x += 3.25;
  car.updateMatrixWorld();
  rig.update(0.05, car, car, 65, false);
  expect(rig.camera.position).toEqual(car.localToWorld(rig.views.cockpit.clone()));
});
