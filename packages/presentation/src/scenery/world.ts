import {
  DirectionalLight,
  Fog,
  HemisphereLight,
  Mesh,
  MeshBasicNodeMaterial,
  MeshStandardNodeMaterial,
  PlaneGeometry,
  RepeatWrapping,
} from 'three/webgpu';
import type { Engine } from '@gameable/core';
import type { Group } from 'three/webgpu';
import type { SceneSettings } from '../settings.js';
import { canvasTexture, foamBox, type SceneryKit } from './kit';

/**
 * Blue sky, soft course lighting and scrolling slime.
 *
 * @param engine Booted host and rendering services.
 * @param kit Shared geometry and materials.
 * @param world Destination lighting and sea group.
 * @param SEA Authored slime height and size.
 * @returns The scrolling slime texture.
 *
 * @example
 * console.log(typeof addWorld);
 */
export function addWorld(engine: Engine, kit: SceneryKit, world: Group, SEA: SceneSettings['sea']) {
  const canvas = document.createElement('canvas');
  canvas.width = 8;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');
  const gradient = ctx.createLinearGradient(0, 0, 0, 256);
  gradient.addColorStop(0, '#5ec8ff');
  gradient.addColorStop(1, '#e6f8ff');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 8, 256);
  engine.scene.background = canvasTexture(canvas);
  engine.scene.fog = new Fog(0xe6f8ff, 80, 220);
  const sky = new HemisphereLight(0xbfeaff, 0xff7ab8, 2);
  const sun = new DirectionalLight(0xffffff, 2.2);
  sun.position.set(20, 55, 5);
  sun.target.position.set(0, 0, -34);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = sun.shadow.camera.bottom = -55;
  sun.shadow.camera.right = sun.shadow.camera.top = 55;
  sun.shadow.camera.near = 0.5;
  sun.shadow.camera.far = 160;
  sun.shadow.normalBias = 0.03;
  engine.renderer.shadowMap.enabled = true;
  world.add(sky, sun, sun.target);

  const slimeCanvas = document.createElement('canvas');
  slimeCanvas.width = slimeCanvas.height = 256;
  const slimeCtx = slimeCanvas.getContext('2d');
  if (!slimeCtx) throw new Error('Canvas 2D context unavailable');
  slimeCtx.fillStyle = '#ed229a';
  slimeCtx.fillRect(0, 0, 256, 256);
  slimeCtx.strokeStyle = '#ff71c3';
  slimeCtx.lineWidth = 8;
  // Periodic waves meet seamlessly across every texture tile edge.
  for (let row = -1; row <= 4; row += 1) {
    slimeCtx.beginPath();
    for (let x = 0; x <= 256; x += 4) {
      const y = row * 64 + Math.sin((x * Math.PI) / 128) * 12;
      if (x === 0) slimeCtx.moveTo(x, y);
      else slimeCtx.lineTo(x, y);
    }
    slimeCtx.stroke();
  }
  const slime = canvasTexture(slimeCanvas);
  slime.wrapS = slime.wrapT = RepeatWrapping;
  slime.repeat.set(44, 44);
  const sea = new Mesh(
    new PlaneGeometry(SEA.size, SEA.size),
    new MeshBasicNodeMaterial({ map: slime }),
  );
  sea.rotation.x = -Math.PI / 2;
  sea.position.set(0, SEA.y, -34);
  world.add(sea);

  const cloudMaterial = new MeshStandardNodeMaterial({ color: 0xffffff, roughness: 1 });
  for (let i = 0; i < 12; i += 1) {
    const side = i % 2 ? 1 : -1;
    for (let puff = 0; puff < 4; puff += 1) {
      const cloud = new Mesh(kit.sphere, cloudMaterial);
      cloud.position.set(
        side * (22 + i * 2) + (puff - 1.5) * 2.3,
        20 + (i % 4) * 4 + (puff % 2),
        14 - i * 10,
      );
      cloud.scale.set(3, 2 + (puff % 2), 2.5);
      world.add(cloud);
    }
  }
  for (let i = 0; i < 8; i += 1) {
    const x = (i % 2 ? 1 : -1) * (18 + (i % 3) * 6);
    const height = 5 + (i % 3) * 3;
    foamBox(
      world,
      kit,
      kit.candy[(i + 3) % 5],
      x,
      SEA.y + height / 2,
      5 - i * 13,
      7,
      height,
      7,
      false,
    );
    foamBox(world, kit, kit.white, x, SEA.y + height, 5 - i * 13, 7.2, 0.3, 7.2, false);
  }
  return slime;
}
