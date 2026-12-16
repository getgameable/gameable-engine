/** Race choices and presentation; the packaged host owns each disposable runtime. */
import { audio } from 'gameable/audio';
import type { Engine } from 'gameable/core';
import {
  GameInstance,
  type GameBootContext,
  type GameHostContext,
  type HostOnline,
  type RunHostOptions,
} from 'gameable/game-host';
import { attachRoomClient } from 'gameable/net/client';
import { chooseRoom, lookSource, type ChosenRoom } from 'gameable/net/page';
import type { InPageAuthority } from 'gameable/net/solo';
import type { CharacterBridge } from 'gameable/host/characters';
import type { HostCharacters, EngineAdapterOptions } from 'gameable/host';
import { DEFAULT_MAX_ENTITIES } from 'gameable';
import { splat } from 'gameable/splat';
import { installScenery } from './scenery';
import { installPlayerVisuals } from './playerVisuals';
import { trackCharacterLoad } from './characterLoad';
import { buildManifest, joltWasmUrl } from './hostAssets';
import { PHYSICS_OPTIONS } from './physicsOptions';
import { installPredictionColliders } from './predictionColliders';
import { predictionMovers } from './predictionMovers';
import { wirePredictedPlayer } from './predictedPlayer';
import { GAME_NAME, pageFeatures } from './session';
import { installRacePage } from './racePage';
import { chooseStart, type RaceStart } from './startMenu';

/** One locked set of menu choices; hook resources belong to this session. */
export class RaceInstance extends GameInstance {
  private page?: ReturnType<typeof installRacePage>;
  private characters?: CharacterBridge;
  private readonly characterLoad = trackCharacterLoad(() => this.characters);

  constructor(private readonly start: RaceStart) {
    super();
  }

  get rejoin(): RaceStart | undefined {
    return this.page?.rejoin;
  }

  override inputOptions(context: GameBootContext) {
    return { pointerLock: true, target: context.canvas };
  }

  override physicsOptions() {
    return { ...PHYSICS_OPTIONS, wasmUrl: joltWasmUrl };
  }

  override pageModules() {
    return [predictionMovers(() => this.engine?.scene), audio(), splat()];
  }

  override setupScene(_context: GameBootContext, engine: Engine): Promise<void> {
    installPredictionColliders(engine.get('physics'));
    this.use(installScenery(engine));
    return Promise.resolve();
  }

  override adapterOptions(
    context: GameBootContext,
    engine: Engine,
    characters: HostCharacters | undefined,
  ): Omit<EngineAdapterOptions, 'modules' | 'thing'> {
    this.characters = characters as CharacterBridge | undefined;
    const page = installRacePage(engine, {
      canvas: context.canvas,
      inputModule: { service: engine.get('input') },
      ...this.start,
      characters: this.characters,
      characterLoad: this.characterLoad,
    });
    this.page = page;
    this.use(() => page.dispose());
    void page.left.then(() => this.leave());
    return { characters, hud: page.hud, localPlayer: () => engine.get('net').localPlayer };
  }

  override bind({ adapter, engine }: GameHostContext): void {
    wirePredictedPlayer(adapter, engine, this.characters, () => engine.get('net').localEntity);
    this.use(installPlayerVisuals(engine, this.characters, this.page!.read));
  }

  // Race's page control keeps pointer lock conditional on room join and start reason.
  override onStart(): void {}
  override pointerLockOnStart(): boolean {
    return false;
  }

  online(): HostOnline {
    return {
      chooseOnlineRoom: async (definition, seed, warn) => {
        const room = await chooseRoom(this.start.mode, {
          game: GAME_NAME,
          look: this.start.look,
          startSolo: async () => (await import('./solo')).playSolo(definition, seed, warn),
        });
        this.use(() => room.solo?.stop());
        return room;
      },
      attachOnline: async (room, { engine, adapter, sandbox, slot, definition, seed, fail }) => {
        const client = await attachRoomClient({
          engine,
          net: engine.get('net'),
          adapter,
          sandbox,
          room,
          slot,
          loop: {
            seed,
            predict: true,
            entityBase: definition.world?.maxEntities ?? DEFAULT_MAX_ENTITIES,
          },
          onDead: (error) => {
            fail(error ?? new Error('the client loop stopped'));
          },
          badge: { actions: false },
        });
        this.use(() => client.dispose());
        this.page!.attachBadge(document.querySelector<HTMLElement>('.aos-room')!);
        return () => engine.get('net').localEntity;
      },
    };
  }

  override features(
    _context: GameBootContext,
    multiplayer: ChosenRoom<InPageAuthority>['multiplayer'],
  ) {
    const engine = () => this.engine;
    const srcOf = lookSource({
      get players() {
        return engine()!.get('net').players;
      },
    });
    return pageFeatures({ multiplayer }, srcOf, this.characterLoad.onLoadFailed);
  }
}

/** The menu can rejoin a closed round, or open again after the previous session left. */
export async function raceSession(previous: GameInstance | undefined): Promise<RunHostOptions> {
  const rejoin = previous instanceof RaceInstance ? previous.rejoin : undefined;
  if (previous && !rejoin) {
    const url = new URL(location.href);
    url.searchParams.delete('room');
    history.replaceState(history.state, '', url.href);
  }
  const start = rejoin ?? (await chooseStart(new URLSearchParams(location.search)));
  const instance = new RaceInstance(start);
  return {
    game: () => import('./game'),
    instance,
    manifest: () => buildManifest(),
    online: () => Promise.resolve(instance.online()),
    xr: false,
    badge: false,
    canvasStart: false,
    capturePageErrors: true,
  };
}
