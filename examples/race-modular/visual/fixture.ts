// Browser-only visual fixture: the production script-only example has no page imports.
import { createEngine } from 'gameable/core';
import {
  createMatchHud,
  installCourseScene,
  installPlayerVisuals,
  parseSettings,
} from 'gameable/presentation';
import { installScenery } from '../../../templates/race/src/scenery';
import { installPlayerVisuals as referencePlayers } from '../../../templates/race/src/playerVisuals';
import { Group, Mesh, CapsuleGeometry, MeshStandardNodeMaterial } from 'three/webgpu';
import settingsJson from '../settings.json';
import type { MatchModel } from 'gameable/presentation';
import type { RaceModel } from '../../../templates/race/src/hudModel';
import '../../../examples/play/src/style.css';
import '../../../packages/presentation/src/themes/gameable.css';
import '../../../packages/presentation/src/themes/raceCandy.css';

const settings = parseSettings(settingsJson);
const mount = document.querySelector<HTMLElement>('#player')!;
mount.dataset.gameableTheme = 'raceCandy';
const canvas = document.createElement('canvas');
mount.append(canvas);
await document.fonts.ready;
const engine = await createEngine({
  canvas,
  modules: [],
  renderer: { backend: 'webgpu', pixelRatioCap: 1 },
});
engine.camera.position.set(0, 7, 11);
engine.camera.lookAt(0, 2, -12);
const state: MatchModel & RaceModel = {
  phase: 'lobby',
  round: 1,
  revision: 1,
  seconds: 0,
  me: 0,
  grounded: true,
  roster: [
    { seat: 0, entity: 7, name: 'Solo', ready: false, loaded: false, place: 0, spectator: false },
  ],
  sfx: { sequence: 0, events: [] },
};
const root = new Group();
root.position.set(0, 3.15, -2);
const bean = new Mesh(new CapsuleGeometry(0.35, 1.6), new MeshStandardNodeMaterial());
bean.name = 'aos:placeholder';
root.add(bean);
engine.graph.spawn(7, root);
const reference = new URLSearchParams(location.search).has('reference');
let offScene = reference
  ? installScenery(engine)
  : installCourseScene(engine, settings.gameplay!, settings.scene!);
let offPlayers = reference
  ? referencePlayers(engine, undefined, () => state)
  : installPlayerVisuals(
      engine,
      undefined,
      () => state,
      settings.gameplay!,
      settings.ui!.players!,
      mount,
    );
const hud = reference
  ? (await import('../../../templates/race/src/pageHud')).createRaceHud(
      () => {},
      undefined,
      () => 'failed',
    )
  : createMatchHud({
      mount,
      hud: settings.ui!.hud!,
      theme: 'raceCandy',
      controls: settings.ui!.controls,
      loadingSeconds: 20,
      ready: () => {},
      character: () => 'failed',
    });
const hudElement = hud.element;
if (!(hudElement instanceof HTMLElement)) throw new Error('Expected a DOM HUD');
if (reference) mount.append(hudElement);
const setPhase = (phase: MatchModel['phase']) => {
  state.phase = phase;
  state.revision++;
  state.seconds = phase === 'countdown' ? 3 : 8;
  hud.set(JSON.stringify({ race: state }));
};
setPhase('lobby');
// Fixed seed/data and one fixed frame: no wall-clock scrolling in comparison shots.
engine.events.emit('engine:frame', { dtReal: 0, frame: 1 } as never);
await engine.renderer.renderAsync(engine.scene, engine.camera);
Object.assign(window, {
  visual: {
    setPhase,
    async rejoin() {
      offPlayers();
      offScene();
      offScene = installCourseScene(engine, settings.gameplay!, settings.scene!);
      offPlayers = installPlayerVisuals(
        engine,
        undefined,
        () => state,
        settings.gameplay!,
        settings.ui!.players!,
        mount,
      );
      engine.events.emit('engine:frame', { dtReal: 0, frame: 1 } as never);
      await engine.renderer.renderAsync(engine.scene, engine.camera);
    },
    sceneOnly() {
      hudElement.hidden = true;
      mount.querySelectorAll<HTMLElement>('.gm-player-tag').forEach((el) => {
        el.hidden = true;
      });
      document.querySelectorAll<HTMLElement>('.race-tag').forEach((el) => {
        el.hidden = true;
      });
    },
    ready: true,
  },
});
