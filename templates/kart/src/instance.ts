import { GameInstance, type GameBootContext, type GameHostContext } from 'gameable/game-host';
import type { Engine } from 'gameable/core';
import { audio } from 'gameable/audio';
import { splat } from 'gameable/splat';
import { clientFeatures } from 'gameable/host/features';
import type { CharacterBridge } from 'gameable/host/characters';
import { onStart, startGame } from 'gameable/host';
import { joltWasmUrl } from './hostAssets';
import { PHYSICS_OPTIONS } from './physicsOptions';
import { chooseCharacter } from './characterSelect';
import { createKartHud } from './pageHud';
import { installTrack } from './scenery';
import { installSeats } from './seats';

/** Race presentation, picker and HUD; the engine owns boot and failures. */
export class KartInstance extends GameInstance {
  /** A cursor game: the host never asks for pointer lock. */
  override pointerLockOnStart(): boolean {
    return false;
  }

  private picking = new AbortController();
  private look: string | undefined;
  private hud: ReturnType<typeof createKartHud> | null = null;
  private track: ReturnType<typeof installTrack> | null = null;
  private offSeats = (): void => {};
  override async prepare({ query }: GameBootContext): Promise<void> {
    const offPick = onStart(() => this.picking.abort());
    this.look = await chooseCharacter(query, this.picking.signal);
    offPick();
  }
  override features() {
    return clientFeatures({
      characters: { srcOf: (id) => (id === 'char.p0' ? this.look : undefined) },
    });
  }
  override inputOptions({ canvas }: GameBootContext) {
    return { pointerLock: false, target: canvas };
  }
  override physicsOptions() {
    return { ...PHYSICS_OPTIONS, wasmUrl: joltWasmUrl };
  }
  override pageModules() {
    return [audio(), splat()];
  }
  override setupScene(_context: GameBootContext, engine: Engine): Promise<void> {
    this.track = installTrack(engine);
    return Promise.resolve();
  }
  override adapterOptions() {
    this.hud = createKartHud();
    return { hud: this.hud };
  }
  override bind({ engine, adapter, characters }: GameHostContext): void {
    this.offSeats = installSeats(engine, adapter, characters as CharacterBridge | undefined, () =>
      this.hud!.read(),
    );
  }
  override afterAttach({ engine }: GameHostContext): void {
    const play = document.createElement('button');
    play.className = 'gm-cta kart-play';
    play.textContent = 'Play Mint Circuit';
    document.body.append(play);
    play.addEventListener('click', () => {
      void startGame({ reason: 'player' });
    });
    this.play = play;
    if (this.picking.signal.aborted) play.hidden = true;
    const offFrame = engine.events.on('engine:frame', () => {
      this.track!.update(this.hud!.read());
    });
    window.addEventListener(
      'pagehide',
      () => {
        offFrame();
        this.offSeats();
        this.track!.dispose();
        play.remove();
        this.hud!.dispose();
        void engine.dispose();
      },
      { once: true },
    );
  }
  private play: HTMLButtonElement | null = null;
  override onStart(): void {
    if (this.play) this.play.hidden = true;
  }
}
