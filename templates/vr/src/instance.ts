import { GameInstance, type GameBootContext, type GameHostContext } from 'gameable/game-host';
import { parseManifest } from 'gameable/assets';
import { audio } from 'gameable/audio';
import type { Engine } from 'gameable/core';
import { splat } from 'gameable/splat';
import { startGame } from 'gameable/host';
import { detectXrSupport, pickXrBackend, xr, xrLights, type XrSupport } from 'gameable/xr';
import type { CharacterBridge } from 'gameable/host/characters';
import sampleUrl from 'gameable/assets/aosrig_v0.glb?url';
import joltWasmUrl from 'jolt-physics/jolt-physics.wasm.wasm?url';
import { Color, DirectionalLight, HemisphereLight } from 'three/webgpu';
import { clientFeatures } from './features';
import { loadPlan, loadVisit, type VisitConfig } from './visit';
import { bindRoom } from './xr';
import './style.css';

/** Character casting and room interaction choices; the engine owns boot. */
export class VrInstance extends GameInstance {
  private config: VisitConfig | null = null;
  private support: XrSupport | null = null;
  private manifest: ReturnType<typeof parseManifest> | undefined;
  private room: ReturnType<typeof bindRoom> | null = null;
  private started = false;
  private tell: (text: string) => void = () => {};
  override async prepare(): Promise<void> {
    this.config = (await loadVisit(location.href, import.meta.env.BASE_URL)).config;
    this.support = await detectXrSupport();
    const plan = loadPlan(this.config, this.support.device !== 'computer');
    const source = plan.first;
    this.manifest = parseManifest({
      version: 1,
      assets: [
        {
          id: 'char.visit',
          type: 'character',
          src: source ?? sampleUrl,
          tags: ['character'],
          rig: { backend: source ? 'aosrig-splat' : 'skinned' },
        },
      ],
    });
  }
  override manifestOptions() {
    return this.manifest;
  }
  override features() {
    return clientFeatures();
  }
  override inputOptions({ canvas }: GameBootContext) {
    return {
      target: canvas,
      pointerLock: false,
      touch: { sticks: 'both' as const },
      overlay: true,
    };
  }
  override physicsOptions() {
    return { wasmUrl: joltWasmUrl };
  }
  override engineOptions() {
    return { xr: true, renderer: { backend: pickXrBackend(this.support!) } };
  }
  override pageModules() {
    const controlsHelp = [
      'Headset: left stick forward, release to teleport; right stick snap turn.',
      'Grip either hand to grab; release to throw. Trigger presses; grip and pull the lever.',
      'A / X: menu. Restart resets the room. Leave exits VR.',
      'Laptop: WASD, mouse drag/look, E use, hold G grab, release throw, R restart.',
      'Gamepad: left stick walk, right stick look, A use, LT grab, Y restart.',
      'Phone: sticks move/look; USE / GRAB; View in your room, tap floor to place, tap switches.',
    ];
    const roomContent = { anchor: [0, 0, 0] as [number, number, number], facing: 0 };
    const xrModule = xr({
      support: this.support!,
      views: { vr: ['lifeSize'], ar: ['lifeSize'] },
      content: () => roomContent,
      numbers: { standBack: 2.5 },
      overlay: document.querySelector<HTMLElement>('#overlay')!,
      walk: 'none',
      comfort: { turn: 'steps' },
      levers: false,
      arShow: 'all',
      caption: () => controlsHelp,
      panel: [
        { id: 'restart-room', label: () => 'Restart room', onPress: () => this.room?.restart() },
      ],
    });
    const roomModule = {
      id: 'vr-room-controls',
      order: -50,
      init() {},
      update: (dt: number) => {
        if (this.started) this.room?.update(dt);
      },
      dispose: () => {
        this.room?.dispose();
      },
    };
    return [audio(), splat(), xrModule, xrLights(xrModule), roomModule];
  }
  override setupScene(_context: GameBootContext, engine: Engine): Promise<void> {
    engine.scene.background = new Color('#141519');
    const sun = new DirectionalLight(0xf2f2f4, 2);
    sun.position.set(2, 5, 2);
    engine.scene.add(new HemisphereLight(0xf2f2f4, 0x141519, 2), sun);
    return Promise.resolve();
  }
  override adapterOptions() {
    return { placeholders: 'bodies' as const };
  }
  override bind({ adapter }: GameHostContext): void {
    this.tell = (text) =>
      adapter.events.push({ tag: 'conversation-event', val: { entity: 1, kind: 'status', text } });
  }
  override afterAttach({
    engine,
    adapter,
    canvas,
    characters: hostCharacters,
  }: GameHostContext): void {
    const characters = hostCharacters as CharacterBridge;
    const status = document.querySelector<HTMLElement>('#status')!;
    const service = engine.get('xr');
    this.room = bindRoom(engine, adapter, service, this.tell);
    // Entity ids are reported once by the guest's init HUD, after level construction.
    let ready = false;
    let previousPresses = -1;
    let previousDoor = false;
    let roomRestarts = 0;
    let roomPresses = 0;
    let roomDoor = false;
    engine.events.on('engine:frame', () => {
      if (!ready && characters.entryOf(1)?.ready) {
        ready = true;
        this.tell('ready');
      }
      const model = adapter.hudModel as {
        presses?: number;
        door?: number;
        props?: number[];
        restarts?: number;
      } | null;
      if (model?.props) this.room?.props(model.props);
      if (model?.restarts !== undefined && model.restarts !== roomRestarts) {
        roomRestarts = model.restarts;
        this.room?.cancel();
      }
      if (model?.presses !== undefined) {
        roomPresses = model.presses;
        roomDoor = model.door === 1;
      }
      if (roomPresses !== previousPresses || roomDoor !== previousDoor) {
        previousPresses = roomPresses;
        previousDoor = roomDoor;
        status.textContent = `${this.config!.name}: ${this.config!.greeting || 'Welcome! Try the props and switches.'} Button presses: ${roomPresses}. Door ${roomDoor ? 'open' : 'closed'}.`;
      }
    });
    this.tell(`greeting:${this.config!.greeting || 'Welcome! Try the props, button and lever.'}`);
    service.on('start', () => {
      this.tell('xr:on');
      void startGame({ reason: 'player' });
    });
    service.on('end', () => {
      this.room?.restart();
      this.tell('xr:off');
    });
    const play = document.querySelector<HTMLButtonElement>('#play')!;
    canvas.addEventListener('mousemove', (event) => {
      if (
        this.started &&
        !service.presenting &&
        document.pointerLockElement !== canvas &&
        event.buttons === 1
      )
        engine.get('input').look(event.movementX, event.movementY);
    });
    play.onclick = () => startGame({ reason: 'player' });
    document.querySelector<HTMLButtonElement>('#restart')!.onclick = () => this.room?.restart();
  }
  /** Preserve the room's existing absence of a capture readiness label. */
  override readiness(): null {
    return null;
  }
  override pointerLockOnStart(): boolean {
    return false;
  }
  override onStart(reason: 'player' | 'capture' | 'playtest'): void {
    this.started = true;
    document.querySelector<HTMLButtonElement>('#play')!.hidden = true;
    const service = this.engine!.get('xr');
    if (reason !== 'capture' && !service.presenting)
      void document.querySelector('canvas')!.requestPointerLock?.();
  }
  override onFailure(error: unknown): 'handled' {
    document.querySelector<HTMLElement>('#status')!.textContent = String(error);
    return super.onFailure(error);
  }
}
