/**
 * `ReplicaWriter` — the authority's world, applied to the page's adapter
 * inside a fixed step: a new welcome's rebuild, the queued commands in order,
 * then the queued rows, blended across the send interval by a
 * `RowInterpolator`. It also keeps this player's own camera and HUD as the
 * authority last set them, because the room sends them only when they change
 * and the page must keep showing them in between.
 */
import type { CameraState, Command, SpawnCmd } from '@gameable/sdk';
import { applyCommand } from '@gameable/wasm-host';

import type { PlayerRow } from '../protocol/types.js';
import type { ClientLoopAdapter } from './ClientLoopAdapter.js';
import type { FramedRowSink, NetService } from './NetService.js';
import { RowInterpolator } from './RowInterpolator.js';

/**
 * What identifies an entity's visible instance across a welcome: the same id
 * with the same renderable asset and the same character bundle is the same
 * thing on screen, worth keeping; anything else is a different entity that
 * happens to reuse the id.
 */
interface EntityIdentity {
  asset?: number;
  bundle?: number;
}

/**
 * @param a One side.
 * @param b The other.
 * @returns True when they describe the same renderable (same asset, same character bundle).
 */
function sameIdentity(a: EntityIdentity, b: EntityIdentity): boolean {
  return a.asset === b.asset && a.bundle === b.bundle;
}

/** Applies the `net` service's queues to an adapter. */
export class ReplicaWriter {
  /** The rows sink: each decoded row goes into the interpolator, tagged with its frame. */
  readonly sink: FramedRowSink;
  /** Each entity's last two rows; writes the blend every step. */
  readonly motion = new RowInterpolator();
  /** Where each rows frame's player trailer goes (the predictor); null ignores it. */
  onPlayer: ((row: PlayerRow) => void) | null = null;
  /** Latest reset generation, retained through welcomes. */
  spawn = 0;
  /** The entities the authority introduced and has not taken away, in spawn order. */
  private readonly known = new Set<number>();
  /** Each known entity's identity, so a fresh welcome can tell "still this" from "replaced". */
  private readonly identity = new Map<number, EntityIdentity>();
  private camera: CameraState | null = null;
  private hud: string | null = null;
  private welcomes = 0;
  private rowsFrame = 0;
  private warnedRange = false;
  private readonly pose = new Float32Array(10);

  /**
   * @param adapter Where the world is drawn.
   * @param net Where it comes from.
   * @param entityBase Where client-local entity ids start; an authority id at or past it is warned about.
   */
  constructor(
    private readonly adapter: ClientLoopAdapter,
    private readonly net: NetService,
    private readonly entityBase = Number.MAX_SAFE_INTEGER,
  ) {
    const position = new Float32Array(3);
    const rotation = new Float32Array(4);
    const scale = new Float32Array(3);
    this.sink = {
      position,
      rotation,
      scale,
      beginFrame: (frame) => {
        this.rowsFrame = frame;
      },
      row: (entity, flags) => {
        this.motion.push(entity, flags, this.rowsFrame, position, rotation, scale);
      },
      player: (row) => {
        this.spawn = row.spawn ?? 0;
        this.onPlayer?.(row);
      },
    };
  }

  /** @returns True when the authority has set this player's camera since the last welcome. */
  get hasCamera(): boolean {
    return this.camera !== null;
  }

  /** @returns True when the authority has set this player's HUD since the last welcome. */
  get hasHud(): boolean {
    return this.hud !== null;
  }

  /**
   * Apply everything that arrived since the last step.
   *
   * @returns True when a new welcome rebuilt the world (the caller restarts
   *   its input sequence).
   */
  apply(): boolean {
    const net = this.net;
    const rebuilt = net.welcomes !== this.welcomes;
    if (rebuilt) {
      this.welcomes = net.welcomes;
      const commands: Command[] = [];
      net.drainCommands((command) => commands.push(command));
      this.reconcile(commands);
    } else {
      net.drainCommands(this.onCommand);
    }
    net.drainRows(this.sink);
    this.motion.step(this.adapter);
    return rebuilt;
  }

  /**
   * Show the step's camera: the authority's for this player when it has set
   * one, else the client guest's own.
   *
   * @param guest The client guest's frame camera, if a guest runs.
   */
  applyCamera(guest: CameraState | undefined): void {
    const camera = this.camera ?? guest;
    if (camera !== undefined) this.adapter.setCamera(camera);
  }

  /**
   * A fresh welcome: reconcile the old world with the new one instead of
   * wiping it. An entity the new welcome still names, with the same asset
   * and the same character bundle, keeps its engine object (and its loaded
   * character) and just gets the new welcome's state; only an entity the new
   * welcome drops, or replaces with a different renderable, is despawned. A
   * reconnect is rare; the allocations here are its cost.
   *
   * @param commands Every command the welcome built, in order.
   */
  private reconcile(commands: readonly Command[]): void {
    const newIdentity = new Map<number, EntityIdentity>();
    for (const command of commands) {
      if (command.tag === 'spawn') newIdentity.set(command.val.entity, { asset: command.val.asset });
      else if (command.tag === 'spawn-character') {
        const id = newIdentity.get(command.val.entity);
        if (id !== undefined) id.bundle = command.val.bundle;
      }
    }
    const kept = new Set<number>();
    for (const entity of this.known) {
      const was = this.identity.get(entity);
      const now = newIdentity.get(entity);
      if (was !== undefined && now !== undefined && sameIdentity(was, now)) kept.add(entity);
    }
    // Children were introduced after their parents, so they go first among
    // what is actually leaving.
    const gone = Array.from(this.known)
      .filter((entity) => !kept.has(entity))
      .reverse();
    for (const entity of gone) {
      this.known.delete(entity);
      this.identity.delete(entity);
      this.motion.remove(entity);
      this.adapter.despawn(entity);
    }
    this.camera = null;
    this.hud = null;
    for (const command of commands) this.applyWelcomeCommand(command, kept);
  }

  /**
   * One command of a welcome being replayed: a kept entity's `spawn`,
   * `add-body` and `spawn-character` are skipped (it already has them, loaded
   * character included) but it is drawn at once at the `spawn`'s pose; every
   * other command (state, visuals, camera, HUD) applies as usual so a kept
   * entity's state matches the new welcome.
   *
   * @param command The command.
   * @param kept Entities carried over from the old world unchanged.
   */
  private applyWelcomeCommand(command: Command, kept: ReadonlySet<number>): void {
    switch (command.tag) {
      case 'spawn': {
        const entity = command.val.entity;
        // The pose always refreshes, kept or not; only a not-kept entity is
        // actually (re)spawned on the adapter. A kept one is written now: no
        // row follows the welcome for an entity that does not move again.
        this.introduce(command.val, kept.has(entity));
        if (kept.has(entity)) return;
        this.known.add(entity);
        this.identity.set(entity, { asset: command.val.asset });
        applyCommand(this.adapter, command);
        return;
      }
      case 'add-body':
      case 'spawn-character':
        // A kept entity already has its body and its loaded character.
        if (kept.has(command.val.entity)) return;
        if (command.tag === 'spawn-character') {
          const id = this.identity.get(command.val.entity);
          if (id !== undefined) id.bundle = command.val.bundle;
        }
        applyCommand(this.adapter, command);
        return;
      default:
        this.onCommand(command);
    }
  }

  /**
   * One authority command, bound once so a drain allocates no closure.
   *
   * @param command The command.
   */
  private readonly onCommand = (command: Command): void => {
    switch (command.tag) {
      case 'spawn':
        this.known.add(command.val.entity);
        this.identity.set(command.val.entity, { asset: command.val.asset });
        this.introduce(command.val);
        break;
      case 'spawn-character': {
        const id = this.identity.get(command.val.entity);
        if (id !== undefined) id.bundle = command.val.bundle;
        break;
      }
      case 'despawn':
        this.known.delete(command.val);
        this.identity.delete(command.val);
        this.motion.remove(command.val);
        break;
      case 'set-player-camera':
        // The room sends this player's only; the page adapter's own player id
        // is fixed when it is made, before the seat is known, so it is kept here.
        if (command.val.player === this.net.localPlayer) this.camera = command.val.camera;
        return;
      case 'set-player-hud':
        if (command.val.player !== this.net.localPlayer || command.val.hud === this.hud) return;
        this.hud = command.val.hud;
        this.adapter.setHud(this.hud);
        return;
      case 'set-player-entity':
        // "Which entity is mine" arrives in each frame's `entity` field.
        return;
      default:
        break;
    }
    applyCommand(this.adapter, command);
  };

  /**
   * @param spawn A replicated spawn: its pose is where the entity blends from.
   * @param kept A fresh welcome kept the entity: it is drawn at that pose now.
   */
  private introduce(spawn: SpawnCmd, kept = false): void {
    if (spawn.entity > this.entityBase && !this.warnedRange) {
      this.warnedRange = true;
      console.warn(
        `gameable: the authority spawned entity ${String(spawn.entity)}, past the client's local id ` +
          `base ${String(this.entityBase)}; pass the game's world.maxEntities as the client loop's entityBase`,
      );
    }
    const pose = this.pose;
    const { position: p, rotation: r, scale: k } = spawn;
    pose[0] = p.x;
    pose[1] = p.y;
    pose[2] = p.z;
    pose[3] = r.x;
    pose[4] = r.y;
    pose[5] = r.z;
    pose[6] = r.w;
    pose[7] = k.x;
    pose[8] = k.y;
    pose[9] = k.z;
    if (kept) this.motion.place(this.adapter, spawn.entity, pose, spawn.visible);
    else this.motion.spawn(spawn.entity, pose);
  }
}
