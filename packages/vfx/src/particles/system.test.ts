import { describe, expect, it } from 'vitest';
import {
  AdditiveBlending,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  NormalBlending,
  Scene,
  SpriteNodeMaterial,
} from 'three/webgpu';
import { createParticles } from './system';
import type { EffectCommand } from './types';

const nodeEnv = globalThis as unknown as {
  gc?: () => void;
  process?: { memoryUsage: () => { heapUsed: number } };
};

function heapUsed(): number {
  nodeEnv.gc?.();
  return nodeEnv.process?.memoryUsage().heapUsed ?? 0;
}

function command(): EffectCommand {
  return {
    action: 'play',
    effect: 1,
    preset: 'trail',
    position: { x: 0, y: 0, z: 0 },
    direction: { x: 0, y: 0, z: 0 },
    scale: 1,
    intensity: 1,
  };
}

describe('createParticles', () => {
  it('constructs without a renderer, adds two billboard pools and disposes idempotently', () => {
    const scene = new Scene();
    const particles = createParticles(scene, { capacity: 32 });
    expect(scene.children).toEqual(particles.objects);
    for (let i = 0; i < 2; i++) {
      const mesh = particles.objects[i] as Mesh<InstancedBufferGeometry, SpriteNodeMaterial>;
      expect(mesh.geometry.instanceCount).toBe(32);
      expect(mesh.frustumCulled).toBe(false);
      expect(mesh.material.transparent).toBe(true);
      expect(mesh.material.depthWrite).toBe(false);
      expect(mesh.material.fog).toBe(true);
      expect(mesh.material.blending).toBe(i === 0 ? AdditiveBlending : NormalBlending);
    }
    particles.handle(command());
    particles.update(0.1, 0.1);
    expect(particles.stats.births).toBe(12);
    expect(particles.stats.alive).toBe(12);
    expect(particles.stats.emitters).toBe(1);
    particles.dispose();
    particles.dispose();
    expect(scene.children).toHaveLength(0);
    particles.handle(command());
    particles.update(1, 0.9);
    expect(scene.children).toHaveLength(0);
  });

  it('keeps pooled upload records and stable heap use over 600-frame update/handle windows', () => {
    const particles = createParticles(new Scene(), { capacity: 64 });
    const cmd = command();
    particles.update(0, 0);
    particles.handle(cmd);
    cmd.action = 'move';
    const mesh = particles.objects[0] as Mesh<InstancedBufferGeometry, SpriteNodeMaterial>;
    const attribute = mesh.geometry.getAttribute('a0') as InstancedBufferAttribute;
    const attributes = Object.values(mesh.geometry.attributes) as InstancedBufferAttribute[];
    let frame = 0;
    // Run the same moving and uploading path during warmup and measurement.
    // Clearing ranges models the renderer consuming each frame's upload.
    function frames(count: number): void {
      for (let i = 0; i < count; i++) {
        for (let a = 0; a < attributes.length; a++) attributes[a].clearUpdateRanges();
        cmd.position.x = frame / 60;
        particles.handle(cmd);
        particles.update(++frame / 60, 1 / 60);
      }
    }
    // Let the JIT settle before measuring; 600 frames leaves cold numeric boxing
    // and compilation inside the first measurement windows on some runtimes.
    frames(6_000);
    const range = attribute.updateRanges[0];
    const growth: number[] = [];
    // Without explicit GC, use more windows so ordinary collection/compilation
    // timing cannot dominate a five-window median. Keep the same byte budget.
    const windows = nodeEnv.gc ? 7 : 25;
    for (let w = 0; w < windows; w++) {
      const before = heapUsed();
      frames(600);
      growth.push(heapUsed() - before);
    }
    growth.sort((a, b) => a - b);
    expect(growth[Math.floor(windows / 2)]).toBeLessThan(100_000);
    frames(32 - (frame % 32));
    expect(attribute.updateRanges[0]).toBe(range);
    expect(particles.stats.births).toBe(2);
    particles.dispose();
  });
});
