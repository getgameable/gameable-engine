// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Engine } from 'gameable/core';
import type { NetService } from 'gameable/net/client';
import { Scene, PerspectiveCamera, Mesh, Texture, PlaneGeometry, MeshBasicNodeMaterial, Group } from 'three/webgpu';
import type { SceneryKit } from '../src/scenery/kit';
import { installScenery } from '../src/scenery';
import { createRaceHud } from '../src/pageHud';
import { installRoomRefusal } from '../src/roomRefusal';
import { GameInstance } from 'gameable/game-host';
import { pageModel } from './pageModel';

vi.mock('../src/sfx', () => ({ play: vi.fn(), unlock: vi.fn() }));
vi.mock('../src/scenery/platforms', () => ({ addPlatforms: () => undefined }));
vi.mock('../src/scenery/gates', () => ({ addGates: () => undefined }));
vi.mock('../src/scenery/world', () => ({
  addWorld: (engine: Engine, _kit: SceneryKit, world: Group) => {
    const texture = new Texture();
    engine.scene.background = new Texture();
    world.add(new Mesh(new PlaneGeometry(), new MeshBasicNodeMaterial({ map: texture })));
    return texture;
  },
}));
if (!('animate' in HTMLElement.prototype))
  Object.defineProperty(HTMLElement.prototype, 'animate', { value: () => ({}) });

afterEach(() => {
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('race page disposal', () => {
  it('scenery unsubscribes, removes reparented movers, releases resources and restores the scene', () => {
    const scene = new Scene();
    const background = new Texture();
    scene.background = background;
    const listeners = new Set<unknown>();
    const off = vi.fn();
    const engine = {
      scene, camera: new PerspectiveCamera(), renderer: { shadowMap: { enabled: false } },
      modules: { has: () => false },
      events: { on: (_name: string, fn: unknown) => {
        listeners.add(fn);
        return () => { listeners.delete(fn); off(); };
      } },
    } as unknown as Engine;
    const dispose = installScenery(engine);
    const sky = scene.background;
    if (!(sky instanceof Texture)) throw new Error('Expected scenery sky texture');
    const skyDispose = vi.spyOn(sky, 'dispose');
    const mesh = scene.children[1].children[0] as Mesh<PlaneGeometry, MeshBasicNodeMaterial>;
    const geometryDispose = vi.spyOn(mesh.geometry, 'dispose');
    const materialDispose = vi.spyOn(mesh.material, 'dispose');
    const textureDispose = vi.spyOn(mesh.material.map!, 'dispose');
    const entity = new Group();
    const mover = scene.children[2];
    entity.add(mover);
    expect(listeners.size).toBe(1);
    dispose();
    dispose();
    expect(listeners.size).toBe(0);
    expect(off).toHaveBeenCalledTimes(1);
    expect(scene.children).toHaveLength(0);
    expect(entity.children).toHaveLength(0);
    expect(scene.background).toBe(background);
    for (const release of [skyDispose, geometryDispose, materialDispose, textureDispose])
      expect(release).toHaveBeenCalledTimes(1);
  });

  it('HUD removes its DOM, READY click listener and keyboard listener', () => {
    const send = vi.fn();
    const hud = createRaceHud(send);
    hud.set(JSON.stringify({ race: pageModel() }));
    const button = document.querySelector<HTMLButtonElement>('.race-hud .gm-cta')!;
    hud.dispose();
    button.click();
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyR' }));
    expect(document.querySelector('.race-hud')).toBeNull();
    expect(send).not.toHaveBeenCalled();
  });

  it('refusal removes its subscription, retry timer, click listener and DOM', () => {
    vi.useFakeTimers();
    const listeners = new Set<() => void>();
    const net = {
      state: 'closed', closeReason: 'busy',
      onChange: (fn: () => void) => {
        listeners.add(fn);
        return () => { listeners.delete(fn); };
      },
    } as unknown as NetService;
    const retry = vi.fn();
    const dispose = installRoomRefusal(net, retry);
    const button = document.querySelector<HTMLButtonElement>('.room-refusal button')!;
    expect(button.disabled).toBe(true);
    expect(vi.getTimerCount()).toBe(1);
    vi.advanceTimersByTime(30_000);
    expect(button.disabled).toBe(false);
    button.click();
    expect(retry).toHaveBeenCalledTimes(1);
    dispose();
    button.click();
    expect(retry).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
    expect(listeners.size).toBe(0);
    expect(document.querySelector('.room-refusal')).toBeNull();
  });

  it('lifetime awaits reverse-order asynchronous disposal and runs all cleanup after a failure', async () => {
    const lifetime = new GameInstance();
    const order: string[] = [];
    lifetime.use(() => { order.push('canvas'); });
    lifetime.use(async () => { await Promise.resolve(); order.push('solo'); });
    lifetime.use(() => { order.push('engine'); throw new Error('renderer'); });
    lifetime.use(() => { order.push('listeners'); });
    const disposed = lifetime.dispose();
    expect(lifetime.dispose()).toBe(disposed);
    await expect(disposed).rejects.toThrow('Game session cleanup failed');
    expect(order).toEqual(['listeners', 'engine', 'solo', 'canvas']);
  });
});
