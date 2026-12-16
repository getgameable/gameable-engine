/** Browser transform/placeholder adapter with a small, delayed character loader. */
import { SceneGraph, type Engine, type HeadlessEngine } from 'gameable/core';
import { createEngineAdapter } from 'gameable/host';
import type { CharacterBridge, CharacterSpawnRequest } from 'gameable/host/characters';
import {
  Group,
  Mesh,
  BoxGeometry,
  MeshBasicNodeMaterial,
  PerspectiveCamera,
  type Scene,
} from 'three/webgpu';
import { wirePredictedCharacter } from '../src/predictedCharacter';
import type { ScriptedNet } from '../../../packages/net/src/client/scriptedNet';

type MotionRequest = Parameters<NonNullable<CharacterBridge['setMotion']>>[1];

export function renderedAdapter(engine: HeadlessEngine, scene: Scene, net: ScriptedNet) {
  const graph = new SceneGraph(scene);
  const page = {
    graph,
    scene,
    camera: new PerspectiveCamera(),
    assets: engine.assets,
    modules: engine.modules,
    events: engine.events,
    ctx: engine.ctx,
    renderer: { domElement: { width: 800, height: 600 }, getPixelRatio: () => 1 },
  } as unknown as Engine;
  const entries = new Map<
    number,
    { request: CharacterSpawnRequest; holder: Group; on: boolean; carry: boolean }
  >();
  const motionRequests: { entity: number; how: MotionRequest }[] = [];
  const geometry = new BoxGeometry();
  const material = new MeshBasicNodeMaterial();
  const characters = {
    clipEnds: [],
    spawn(request: CharacterSpawnRequest) {
      const holder = new Group();
      holder.name = `character:${request.entity}`;
      holder.position.y = request.groundOffset ?? 0;
      request.parent!.add(holder);
      entries.set(request.entity, { request, holder, on: true, carry: true });
    },
    setMotion(entity: number, how: MotionRequest) {
      motionRequests.push({ entity, how: { ...how } });
      const entry = entries.get(entity);
      if (!entry) return false;
      if (how.on !== undefined) entry.on = how.on;
      if (how.carry !== undefined) entry.carry = how.carry;
      return true;
    },
    update() {
      // The local seat keeps its takes, but carry off leaves the body on its root.
      // The real bridge's corresponding holder behavior is tested in characters.test.ts.
      for (const entry of entries.values())
        entry.holder.position.x = entry.on && entry.carry ? -0.75 : 0;
    },
    despawn(entity: number) {
      entries.get(entity)?.holder.removeFromParent();
      entries.delete(entity);
    },
    setState() {},
    entryOf() {
      return null;
    },
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  } as unknown as CharacterBridge;
  const adapter = createEngineAdapter(page, {
    characters,
    hud: false,
    ui: false,
    warn: () => undefined,
  });
  const rows: { entity: number; flags: number; position: number[] }[] = [];
  const write = adapter.setTransformFromHost.bind(adapter);
  adapter.setTransformFromHost = (entity, flags, position, rotation, scale) => {
    rows.push({ entity, flags, position: Array.from(position) });
    write(entity, flags, position, rotation, scale);
  };
  wirePredictedCharacter(adapter, page, characters, () => net.localEntity);
  function attach(entity: number): void {
    const entry = entries.get(entity)!;
    entry.holder.add(new Mesh(geometry, material));
    entry.request.onAttached?.();
  }
  return {
    adapter: Object.assign(adapter, { rows }),
    page,
    characters,
    graph,
    entries,
    motionRequests,
    attach,
  };
}
