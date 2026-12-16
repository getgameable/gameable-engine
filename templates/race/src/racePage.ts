import { onStart, startGame } from 'gameable/host';
import type { Engine } from 'gameable/core';
import type { CharacterBridge } from 'gameable/host/characters';
import type { input } from 'gameable/input';
import { roomHref, type RoomMode } from 'gameable/net/page';
import { createRaceHud } from './pageHud';
import { installLobbyCharacter } from './lobbyCharacter';
import { createLoadingSender } from './loadingSender';
import { installLeave } from './leaveControl';
import { installRoomRefusal } from './roomRefusal';
import { installClosedRace } from './closedRace';
import type { RaceStart } from './startMenu';
import { installTestHooks } from './testHooks';
import type { trackCharacterLoad } from './characterLoad';
import { Loaded, Ready } from './messages';
import type { RaceModel } from './hudModel';
import { installSfx } from './sfx';

/** @param engine Booted engine. @param options Page-owned controls and load tracking. @returns Page DOM and listeners. */
export function installRacePage(engine: Engine, options: {
  canvas: HTMLCanvasElement;
  inputModule: Pick<ReturnType<typeof input>, 'service'>;
  look: string | undefined;
  mode: RoomMode;
  characters: CharacterBridge | undefined;
  characterLoad: ReturnType<typeof trackCharacterLoad>;
}) {
  const net = engine.get('net');
  const offSfx = installSfx();
  const lobby = installLobbyCharacter(net, options.look);
  const looks = new Map<number, string | undefined>();
  let seenPlayers: typeof net.players | undefined;
  syncLooks(null);
  const hud = createRaceHud(
    () => { net.send(Ready.name, null); },
    (model) => { syncLooks(model); lobby.update(model); },
    options.characterLoad.read,
    lobby.element,
  );
  const leave = installLeave();
  let rejoin: RaceStart | undefined;
  const offClosed = installClosedRace(net, () => {
    const player = net.players.find((row) => row.id === net.localPlayer);
    rejoin = {
      look: player ? player.look : options.look,
      mode: net.room === null ? options.mode : { kind: 'join', code: net.room },
    };
    leave.leave();
  }, leave.leave, () => {
    hud.dispose();
    lobby.dispose();
  });
  const refusal = installRoomRefusal(net, leave.leave);
  const read = (): RaceModel | null => (hud.model as { race?: RaceModel } | null)?.race ?? null;
  const loaded = createLoadingSender(
    () => options.characters, options.characterLoad.failed,
    (round) => net.send(Loaded.name, { round }),
  );
  // onChange only reports connection state. Like the bridge, poll roster looks;
  // reset before the HUD or loading sender reads the reused entity's load state.
  function syncLooks(model: RaceModel | null): void {
    const players = net.players;
    // NetClient replaces the roster array when a players frame arrives.
    if (players === seenPlayers) return;
    let pending = false;
    for (const seat of looks.keys()) {
      if (players.some((player) => player.id === seat)) continue;
      const entity = model?.roster.find((row) => row.seat === seat)?.entity;
      if (entity !== undefined) options.characterLoad.reset(entity);
      looks.delete(seat);
    }
    for (const player of players) {
      if (looks.has(player.id) && looks.get(player.id) !== player.look) {
        const entity = model?.roster.find((row) => row.seat === player.id)?.entity;
        if (entity === undefined) {
          pending = true;
          continue;
        }
        options.characterLoad.reset(entity);
      }
      looks.set(player.id, player.look);
    }
    if (!pending) seenPlayers = players;
  }
  function rememberJoin(): void {
    // PageRoom remembers new/quick rooms. Menu joins also need an address,
    // whereas a shared link already has one before boot.
    if (options.mode.kind !== 'join' || net.state !== 'joined' || net.room === null) return;
    const href = roomHref(location.href, net.room);
    if (href !== location.href) history.replaceState(history.state, '', href);
  }
  rememberJoin();
  const offNet = net.onChange(rememberJoin);
  const offFrame = engine.events.on('engine:frame', () => {
    const model = read();
    syncLooks(model);
    loaded(model);

  });
  const hint = document.getElementById('hint')!;
  hint.classList.remove('hidden');
  let played = false;
  const offStart = onStart(({ reason }) => {
    played = true;
    if (reason === 'player' && net.state === 'joined') options.inputModule.service?.requestPointerLock();
    hint.classList.add('hidden');
  });
  const click = (): void => {
    if (net.state !== 'joined') return;
    if (played) options.inputModule.service?.requestPointerLock();
    else void startGame({ reason: 'player' });
  };
  options.canvas.addEventListener('click', click);
  const offHooks = new URLSearchParams(location.search).get('test') === '1'
    ? installTestHooks(net) : undefined;
  return {
    hud, read, left: leave.left,
    get rejoin(): RaceStart | undefined { return rejoin; },
    leave: leave.leave,
    attachBadge(badge: HTMLElement): void { leave.mount(badge, hud.element); },
    async dispose(): Promise<void> {
      offStart();
      offFrame();
      offNet();
      offHooks?.();
      options.canvas.removeEventListener('click', click);
      document.exitPointerLock?.();
      hint.classList.add('hidden');
      lobby.dispose();
      offClosed();
      refusal();
      leave.dispose();
      hud.dispose();
      await offSfx();
    },
  };
}
