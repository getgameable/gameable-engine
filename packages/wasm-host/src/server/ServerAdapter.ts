/**
 * `ServerAdapter` — the {@link EngineAdapter} an authority runs.
 *
 * The page's `createEngineAdapter` turns `frame-output` into three.js objects;
 * this one turns it into a `WorldRecord` and forwards the body commands
 * to the Jolt world (both in the `WorldAdapter` base), and keeps the tick's
 * one-shot commands and the players' cameras and HUDs for the replicator.
 * What lasts (material parameters, expression, look-at, clip weights) goes on
 * the record; what happens once (lines, sounds, the listener, preloads) goes
 * to `transient`. What a `local-commands` entry does stays off both and off
 * the sends: it never leaves the authority (see `WorldAdapter.localScope`). It imports no three and allocates nothing per tick: records
 * are made at spawn, everything else is pooled.
 */
import type { PhysicsService } from '@gameable/physics-jolt';
import type {
  PlayMusicCmd,
  SetMusicLayerCmd,
  PlaySoundOnBeatCmd,
  SetBusFxCmd,
  SetSoundOcclusionCmd,
  EffectCmd,
  PostCmd,
  AssetId,
  AudioBus,
  CameraState,
  Command,
  Entity,
  EjectCharacterCmd,
  HitCharacterCmd,
  ExchangeCmd,
  ExpressionSpace,
  GameEvent,
  MaterialValue,
  Quat,
  MachineCmd,
  RideCmd,
  SeatedMoveCmd,
  SeatedTargetCmd,
  SendCmd,
  SoundId,
  ThingCmd,
  Vec3,
  WorldEvent,
} from '@gameable/sdk';

import type { EngineAdapter } from '../adapter/EngineAdapter';
import { NoDataSink } from './NoDataSink';
import { PlayerViews } from './PlayerViews';
import { TransientCommands } from './TransientCommands';
import type {
  DataSink,
  PerPlayerOutput,
  RiderDoor,
  ServerAdapterOptions,
  ThingDoor,
} from './types';
import { WorldAdapter } from './WorldAdapter';

/**
 * The guest's commands applied to a world record instead of a scene.
 *
 * @example
 * ```ts
 * import { applyOutput, ServerAdapter } from 'gameable/host/server';
 *
 * const adapter = new ServerAdapter(physics);
 * adapter.beginTick();
 * applyOutput(adapter, sandbox.tick(input));
 * console.log(adapter.world.entities.size, adapter.transient.length);
 * ```
 */
export class ServerAdapter extends WorldAdapter implements EngineAdapter {
  /** The authority applies `frame-output.local-commands`. */
  readonly appliesLocal = true;
  /** Host events for the guest's next tick; the server loop drains it. */
  readonly events: GameEvent[] = [];
  /** `perPlayer[id]`: what each player is shown; made when a command first names them. */
  readonly perPlayer: PerPlayerOutput[];
  /** This tick's sends with no `to`, for every player; cleared by `beginTick()`. */
  readonly broadcasts: readonly SendCmd[];
  /**
   * Every send of this tick, broadcasts and private alike, in the order the
   * guest emitted them; cleared by `beginTick()`. The replicator walks this,
   * so a player gets their messages in emission order.
   */
  readonly sends: readonly SendCmd[];

  private readonly views: PlayerViews;
  private readonly data: DataSink;
  /** Where the `thing` command goes, or null: a server with no made world. */
  private readonly things: ThingDoor | null;
  /** Where the riders' commands go, or null: a server with no riders' bodies. */
  private readonly riders: RiderDoor | null;
  private readonly transients = new TransientCommands();

  /**
   * @param physics The Jolt world bodies are forwarded to.
   * @param options Body table size, warning sink and data sink.
   */
  constructor(physics: PhysicsService, options: ServerAdapterOptions = {}) {
    super(physics, options);
    this.views = new PlayerViews(this.warnings);
    this.perPlayer = this.views.list;
    this.broadcasts = this.views.broadcasts;
    this.sends = this.views.log;
    this.data = options.dataSink ?? new NoDataSink(this.warnings);
    this.things = options.things ?? null;
    this.riders = options.riders ?? null;
  }

  /**
   * @returns This tick's one-shot commands (`say`, `play-sound`, `stop-sound`,
   *   `set-listener`, `load-asset`), as pooled copies, in the order sent.
   */
  get transient(): readonly Command[] {
    return this.transients.list;
  }

  /**
   * Start a tick: advance the frame, empty the spawn and despawn logs and
   * forget the last tick's one-shots and sends.
   */
  beginTick(): void {
    // A command that threw inside the local span left `local` set; a tick starts shared.
    this.local = false;
    this.world.advance();
    this.transients.rewind();
    this.views.rewind();
  }

  // -- persistent visual state, on the record --------------------------------

  setMaterialParam(entity: Entity, name: string, value: MaterialValue): void {
    if (this.writable(entity)) this.world.setMaterialParam(entity, name, value);
  }

  setClipWeights(
    entity: Entity,
    clips: readonly string[],
    weights: ArrayLike<number>,
    timeScale: number,
  ): void {
    if (this.writable(entity)) this.world.setClipWeights(entity, clips, weights, timeScale);
  }

  setExpression(entity: Entity, space: ExpressionSpace, weights: ArrayLike<number>): void {
    if (this.writable(entity)) this.world.setExpression(entity, space, weights);
  }

  lookAt(entity: Entity, target: Vec3 | undefined, weight: number): void {
    if (this.writable(entity)) this.world.lookAt(entity, target, weight);
  }

  // -- one-shots, copied for the replicator -----------------------------------

  say(entity: Entity, text: string, audio: AssetId | undefined, visemes: string | undefined): void {
    if (!this.local) this.transients.say(entity, text, audio, visemes);
  }

  playSound(
    sound: SoundId,
    asset: AssetId,
    entity: Entity | undefined,
    position: Vec3 | undefined,
    volume: number,
    pitch: number,
    looping: boolean,
    bus: AudioBus,
  ): void {
    if (this.local) return;
    this.transients.playSound(sound, asset, entity, position, volume, pitch, looping, bus);
  }

  /** Forward play-music.
   *
   * @param command Guest payload.
   */
  playMusic(command: PlayMusicCmd): void {
    if (!this.local) this.transients.playMusic(command);
  }
  /** Forward stop-music.
   *
   * @param command Guest payload.
   */
  stopMusic(command: number): void {
    if (!this.local) this.transients.stopMusic(command);
  }
  /** Forward set-music-layer.
   *
   * @param command Guest payload.
   */
  setMusicLayer(command: SetMusicLayerCmd): void {
    if (!this.local) this.transients.setMusicLayer(command);
  }
  /** Forward play-sound-on-beat.
   *
   * @param command Guest payload.
   */
  playSoundOnBeat(command: PlaySoundOnBeatCmd): void {
    if (!this.local) this.transients.playSoundOnBeat(command);
  }
  /** Forward set-bus-fx.
   *
   * @param command Guest payload.
   */
  setBusFx(command: SetBusFxCmd): void {
    if (!this.local) this.transients.setBusFx(command);
  }
  /** Forward set-sound-occlusion.
   *
   * @param command Guest payload.
   */
  setSoundOcclusion(command: SetSoundOcclusionCmd): void {
    if (!this.local) this.transients.setSoundOcclusion(command);
  }
  effect(command: EffectCmd): void {
    if (!this.local) this.transients.effect(command);
  }

  setPost(command: PostCmd): void {
    if (!this.local) this.transients.setPost(command);
  }

  stopSound(sound: SoundId, fadeMs: number): void {
    if (!this.local) this.transients.stopSound(sound, fadeMs);
  }

  setListener(position: Vec3, rotation: Quat, velocity: Vec3): void {
    if (!this.local) this.transients.setListener(position, rotation, velocity);
  }

  loadAsset(asset: AssetId, priority: number): void {
    if (!this.local) this.transients.loadAsset(asset, priority);
  }

  // -- the players' views and messages -------------------------------------------

  setCamera(camera: CameraState): void {
    this.views.setCamera(camera);
  }

  /** Page UI has no authority-side renderer. */
  setUi(): void {
    // The authority drops the page's UI payload.
  }

  setHud(json: string | undefined): void {
    this.views.setHud(json);
  }

  setPlayerCamera(player: number, camera: CameraState): void {
    if (!this.local) this.views.setPlayerCamera(player, camera);
  }

  setPlayerHud(player: number, hud: string): void {
    if (!this.local) this.views.setPlayerHud(player, hud);
  }

  send(to: number | undefined, name: string, payload: string, reliable: boolean): void {
    if (!this.local) this.views.send(to, name, payload, reliable);
  }

  // The room's store: Task 5.2's sink, or one that warns.
  savePlayerData(player: number, data: string): void {
    this.data.savePlayer(player, data);
  }

  saveGameData(data: string): void {
    this.data.saveGame(data);
  }

  setPlayerEntity(player: number, entity: Entity, spawn?: number): void {
    if (!this.local) this.world.setPlayerEntity(player, entity, spawn);
  }

  exchange(command: ExchangeCmd): void {
    this.data.exchange(command);
  }

  // -- page-only commands -------------------------------------------------------

  conversation(): void {
    this.warnings.warn('gameable: conversation commands are ignored on the server');
  }

  cutscene(): void {
    this.warnings.warn("gameable: cutscene commands are a page's; the server ignores them");
  }

  thing(command: ThingCmd): void {
    if (this.things === null) {
      this.warnings.warn("gameable: a made world's things are a page's; the server ignores them");
      return;
    }
    this.things.thing(
      command.action,
      command.thing,
      command.vector.x,
      command.vector.y,
      command.vector.z,
    );
  }

  hitCharacter(
    entity: Entity,
    at: Vec3,
    direction: Vec3,
    strength: HitCharacterCmd['strength'],
  ): void {
    if (this.riders === null) {
      this.warnings.warn(
        "gameable: hit-character is a page command (the character's physics body lives with its " +
          'drawing); the server ignores it',
      );
      return;
    }
    if (
      !this.riders.hit(
        entity,
        [at.x, at.y, at.z],
        [direction.x, direction.y, direction.z],
        strength.tag === 'push' ? strength.val : strength.tag,
      )
    ) {
      this.warnings.warn(
        'gameable: hit-character on a rider that is not thrown is a page command (the body is drawn there); the server ignores it',
      );
    }
  }

  fightState(): void {
    this.warnings.warn(
      'gameable: fight-state is a page command (the body is posed where it draws); the server ignores it',
    );
  }

  fightHit(): void {
    this.warnings.warn('gameable: fight-hit is a page command; the server ignores it');
  }

  fightFall(): void {
    this.warnings.warn('gameable: fight-fall is a page command; the server ignores it');
  }

  fightGetUp(): void {
    this.warnings.warn('gameable: fight-get-up is a page command; the server ignores it');
  }

  fightCamera(): void {
    this.warnings.warn('gameable: fight-camera is a page command; the server ignores it');
  }

  recoverCharacter(entity: Entity): void {
    if (this.riders === null) {
      this.warnings.warn('gameable: recover-character is a page command; the server ignores it');
      return;
    }
    const stands = this.riders.recover(entity);
    if (stands === null) return;
    const [x, y, z] = stands.position;
    const [qx, qy, qz, qw] = stands.rotation;
    this.seatRider(entity, x, y, z, qx, qy, qz, qw, true);
    this.events.push({
      tag: 'anim-event',
      val: { entity, clip: 'ragdoll', name: 'recovered', time: 0 },
    });
  }

  setCharacterMotion(): void {
    // Silent: a game says how its characters move on every side; the takes play on the page.
  }

  walkCharacterTo(): void {
    this.warnings.warn(
      'gameable: walk-character-to is a page command (the takes that walk a character play ' +
        'with its drawing); the server ignores it',
    );
  }

  faceCharacter(): void {
    this.warnings.warn('gameable: face-character is a page command; the server ignores it');
  }

  stopCharacterWalk(): void {
    // Silent: the walk it gives up was never begun here.
  }

  doCharacterAction(): void {
    this.warnings.warn('gameable: do-character-action is a page command; the server ignores it');
  }
  seatedMove(command: SeatedMoveCmd): void {
    if (this.riders?.seatedMove === undefined) {
      this.warnings.warn('gameable: seated-move is a page command; the server ignores it');
      return;
    }
    const { entity, move, side, hands, rate, hold, target } = command;
    this.riders.seatedMove(entity, {
      move,
      side,
      hands,
      rate,
      hold,
      ...(target === undefined ? {} : { target: [target.x, target.y, target.z] as const }),
    });
  }
  stopSeatedMove(entity: Entity): void {
    // (without a door: silent, the move it lets go of was never begun here)
    this.riders?.stopSeatedMove?.(entity);
  }
  seatedTarget(command: SeatedTargetCmd): void {
    // (without a door: silent, a target for a move the page plays)
    const t = command.target;
    this.riders?.seatedTarget?.(command.entity, t === undefined ? null : [t.x, t.y, t.z]);
  }
  ejectCharacter(command: EjectCharacterCmd): void {
    if (this.riders === null) {
      this.warnings.warn('gameable: eject-character is a page command; the server ignores it');
      return;
    }
    const { entity, linear, angular, centre } = command;
    this.riders.eject(
      entity,
      [linear.x, linear.y, linear.z],
      [angular.x, angular.y, angular.z],
      centre === undefined ? null : [centre.x, centre.y, centre.z],
      this.world.get(entity)?.character?.bundle,
    );
  }
  machine(command: MachineCmd): void {
    if (this.things?.machine === undefined) {
      this.warnings.warn("gameable: a made world's things are a page's; the server ignores machine");
      return;
    }
    const { thing, ...tuning } = command;
    this.things.machine(thing, tuning);
  }
  ride(command: RideCmd): void {
    if (this.things?.ride === undefined) {
      this.warnings.warn("gameable: a made world's things are a page's; the server ignores ride");
      return;
    }
    const { thing, entity, ...options } = command;
    this.things.ride(thing, entity, options);
  }

  /**
   * The step's body rows onto the entities they drive, then every rider's entity onto its seat (a made world's
   * `riders`), its pose stamped as the step's; a seat's first step is a teleport, so clients snap to it.
   *
   * @param rows Stride-15 rows from `PhysicsWorld.readBodies`.
   * @param count Rows to read.
   */
  override applyBodyRows(rows: Float32Array, count: number): void {
    super.applyBodyRows(rows, count);
    this.things?.notices?.(this.worldEvent);
    this.things?.riders?.(this.seatRider);
    // (a thrown rider's entity on its hips: the rows wrote it where its last part is)
    this.riders?.thrown(this.thrownRider, this.fell);
    this.riders?.moves?.(this.moment);
  }

  /**
   * A moment of a move from the seat: the `motion-event` the page's bridge sends.
   *
   * @param entity The rider's entity.
   * @param said The moment.
   */
  private readonly moment = (
    entity: number,
    said: {
      readonly kind: 'started' | 'contact' | 'release' | 'done' | 'failed';
      readonly name: string;
      readonly reason: string;
      readonly limb: number;
      readonly point: readonly [number, number, number];
      readonly velocity: readonly [number, number, number];
      readonly facing: number;
      readonly amount: number;
    },
  ): void => {
    this.events.push({
      tag: 'motion-event',
      val: {
        entity,
        kind: said.kind,
        name: said.name,
        reason: said.reason,
        limb: said.limb,
        object: -1,
        point: { x: said.point[0], y: said.point[1], z: said.point[2] },
        velocity: { x: said.velocity[0], y: said.velocity[1], z: said.velocity[2] },
        facing: said.facing,
        amount: said.amount,
      },
    });
  };

  /**
   * A thrown rider's entity where its hips are this step.
   *
   * @param entity The rider's entity.
   * @param x Its position.
   * @param y Its position.
   * @param z Its position.
   * @param qx Its turn.
   * @param qy Its turn.
   * @param qz Its turn.
   * @param qw Its turn.
   */
  private readonly thrownRider = (
    entity: number,
    x: number,
    y: number,
    z: number,
    qx: number,
    qy: number,
    qz: number,
    qw: number,
  ): void => {
    this.seatRider(entity, x, y, z, qx, qy, qz, qw, false);
  };

  /**
   * What the made world tells a script: the `world-event` the page's bridge sends.
   *
   * @param event The event, copied (the door reuses its record).
   */
  private readonly worldEvent = (event: WorldEvent): void => {
    this.events.push({
      tag: 'world-event',
      val: {
        kind: event.kind,
        thing: event.thing,
        text: event.text,
        position: { x: event.position.x, y: event.position.y, z: event.position.z },
        rotation: {
          x: event.rotation.x,
          y: event.rotation.y,
          z: event.rotation.z,
          w: event.rotation.w,
        },
        strength: event.strength,
      },
    });
  };

  /**
   * A thrown body came to rest: the `anim-event` the page's bridge sends.
   *
   * @param entity The rider's entity.
   * @param name The event's name.
   */
  private readonly fell = (entity: number, name: 'fell'): void => {
    this.events.push({ tag: 'anim-event', val: { entity, clip: 'ragdoll', name, time: 0 } });
  };

  /**
   * Where a rider's entity is this step, written onto its record.
   *
   * @param entity The rider's entity.
   * @param x Its position.
   * @param y Its position.
   * @param z Its position.
   * @param qx Its turn.
   * @param qy Its turn.
   * @param qz Its turn.
   * @param qw Its turn.
   * @param snap Whether it is put there at once (a seat's first step).
   */
  private readonly seatRider = (
    entity: number,
    x: number,
    y: number,
    z: number,
    qx: number,
    qy: number,
    qz: number,
    qw: number,
    snap: boolean,
  ): void => {
    const record = this.world.get(entity);
    if (record === undefined) return;
    record.position[0] = x;
    record.position[1] = y;
    record.position[2] = z;
    record.rotation[0] = qx;
    record.rotation[1] = qy;
    record.rotation[2] = qz;
    record.rotation[3] = qw;
    if (snap) this.world.teleport(entity);
    else this.world.touchPose(record);
  };

  cancelCharacterAction(): void {
    // Silent: the action it takes back was never begun here.
  }

  setPointerLock(): void {
    this.warnings.warn('gameable: set-pointer-lock is a page command; the server ignores it');
  }

  pausePush(): void {
    this.warnings.warn('gameable: pause is a page command; the server ignores it');
  }
  pausePop(): void {
    this.warnings.warn('gameable: pause is a page command; the server ignores it');
  }
  setTimeScale(): void {
    this.warnings.warn('gameable: set-time-scale is not supported on the server; ignored');
  }

  playtest(): void {
    // Silent: a playtest is the page's; the authority keeps no recorder.
  }

  /** Forget every entity, body mapping and pending one-shot. The physics world is not ours. */
  dispose(): void {
    this.world.dispose();
    this.transients.rewind();
    this.events.length = 0;
  }
}
