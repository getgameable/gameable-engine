import { predictionMovers } from './predictionMovers';
import { installPredictionCourse } from './predictionCourse';
import { wirePredictedCharacter } from './predictedCharacter';
import {
  bindFeatures,
  installGameRuntime,
  createEngine,
  resolveFeatures,
  type Engine,
} from '@gameable/core';
import { audio } from '@gameable/audio';
import { input } from '@gameable/input';
import { physics } from '@gameable/physics-jolt';
import { installSceneLighting, splat } from '@gameable/splat';
import { world, createWorldBridge, type WorldBridge } from '@gameable/world';
import {
  createEngineAdapter,
  createEngineHost,
  createGameSlot,
  createHostLoop,
  createSandbox,
} from '@gameable/wasm-host';
import {
  createMatchHud,
  createSessionLifetime,
  createSession,
  runSessions,
  createStartMenu,
  createRoomsScreen,
  openCharacterScreen,
  createConnectionScreen,
  createErrorScreen,
  characterName,
  canChangeCharacter,
  directStart,
  errorModel,
  type StartIntent,
  type LoadingModel,
  createLoadingScreen,
  installCourseScene,
  installPlayerVisuals,
} from 'gameable/presentation';
import {
  lookSource,
  lookFromLink,
  roomsEndpoint,
  type MyCharactersResult,
} from 'gameable/net/page';
import { listPublicRooms } from 'gameable/host/features';
import { characterFeature } from '@gameable/character/features';
import { multiplayerFeature } from '@gameable/rooms/features';
import type { CharacterBridge } from '@gameable/character/host';
import { attachRoomClient, type RoomClient } from '@gameable/net/client';
import { startPlaySolo, type InPageAuthority } from '@gameable/net/solo';
import {
  assertRuntimeComposition,
  bundleGuest,
  loadPlayerData,
  settingsPlan,
  onlineRoomOptions,
} from './settings';
import { pageWatchdog } from './pageWatchdog';
import { prepareLevel } from './level';
import { showWorldSplats } from './worldSplats';
import styles from './style.css?inline';
import gameableTheme from '../../../packages/presentation/src/themes/gameable.css?inline';
import raceCandyTheme from '../../../packages/presentation/src/themes/raceCandy.css?inline';
import joltWasmUrl from 'jolt-physics/jolt-physics.wasm.wasm?url';

installGameRuntime();

declare const __ENGINE_VERSION__: string;
declare const __ENGINE_COMPOSITION__: import('@gameable/bundle').EngineComposition;
declare const __GUEST_CONTRACT__: string;
/** One pinned session in a caller-owned mount.
 * @example
 * const options: StartOptions = { storageBase: location.origin, gameId: 'tiny-game',
 *   manifest: await (await fetch('/games/tiny-game/1.0.0/manifest.json')).json(), mount: document.body, mode: 'solo' };
 * console.log(options.gameId);
 */
export interface StartOptions {
  storageBase: string;
  gameId: string;
  manifest: unknown;
  mount: HTMLElement;
  mode: 'online' | 'solo';
  /** Guest linear-memory limit in bytes. Default 512 MiB for each page guest. */
  guestMemoryLimitBytes?: number;
  roomsUrl?: string;
  roomCode?: string;
  look?: string;
  roomPage?: { location: { readonly href: string }; history: Pick<History, 'replaceState'> };
  loadCharacters?: (fresh?: boolean) => Promise<MyCharactersResult>;
  openStudio?: () => void;
  copyLink?: (text: string) => Promise<void>;
  onRoom?: (code: string | null) => void;
  onExit?: (action: 'menu' | 'rejoin', roomCode?: string) => void;
  onLook?: (look: string | undefined, name?: string) => void;
}
/** Boot the generic host and compiled guest; dispose the returned session when leaving.
 * @example
 * const manifest = await (await fetch('/games/tiny-game/1.0.0/manifest.json')).json();
 * const session = await start({ storageBase: location.origin, gameId: 'tiny-game', manifest, mount: document.body, mode: 'solo' });
 * await session.dispose();
 */
export async function start(options: StartOptions) {
  const reportBuild = {
    gameId: options.gameId,
    engineVersion: __ENGINE_VERSION__,
    composition: __ENGINE_COMPOSITION__.compositionId,
  };
  Object.assign(window, { __gameableReportBuild: reportBuild });
  const data = await loadPlayerData(options.storageBase, options.gameId, options.manifest);
  Object.assign(reportBuild, { gameId: data.manifest.gameId, version: data.manifest.version });
  assertRuntimeComposition(
    data.manifest,
    __ENGINE_COMPOSITION__,
    __ENGINE_VERSION__,
    __GUEST_CONTRACT__,
  );
  if (!data.settings.ui?.menu) return startSession(options, data);
  const ui = data.settings.ui;
  const controller = new AbortController();
  const style = options.mount.ownerDocument.createElement('style');
  style.textContent = styles + gameableTheme + raceCandyTheme;
  options.mount.append(style);
  let look =
    ui.characters && options.look !== undefined ? lookFromLink(options.look) : options.look;
  if (ui.characters && options.look === undefined) {
    try {
      look =
        lookFromLink(
          new URL(location.href).searchParams.get('look') ??
            localStorage.getItem(ui.characters.storageKey) ??
            '',
        ) ?? undefined;
    } catch {
      /* Storage is optional. */
    }
  }
  let selectedName = characterName(null, look);
  let chosen = false;
  let finish: ((action: 'menu' | 'rejoin' | 'stop') => void) | undefined;
  const remember = (value: string | undefined) => {
    look = value;
    if (ui.characters)
      try {
        if (value) localStorage.setItem(ui.characters.storageKey, value);
        else localStorage.removeItem(ui.characters.storageKey);
      } catch {
        /* The current visit still uses the choice. */
      }
  };
  const pick = async (overlay: boolean) => {
    if (!ui.characters) return true;
    const choice = await openCharacterScreen({
      mount: options.mount,
      settings: ui.characters,
      load: options.loadCharacters?.bind(undefined, overlay),
      openStudio: options.openStudio,
      previous: look,
      overlay,
      signal: controller.signal,
    });
    if (choice.kind === 'cancel') return false;
    chosen = true;
    remember(choice.look);
    selectedName = choice.name;
    return true;
  };
  const choose = async (): Promise<StartIntent | undefined> => {
    if (controller.signal.aborted) return undefined;
    if (!chosen && !(await pick(false))) return undefined;
    return new Promise((resolve) => {
      let rooms: ReturnType<typeof createRoomsScreen> | undefined;
      const close = (intent?: StartIntent) => {
        controller.signal.removeEventListener('abort', cancel);
        rooms?.dispose();
        menu.dispose();
        resolve(intent && { ...intent, look });
      };
      const cancel = () => close();
      const menu = createStartMenu({
        mount: options.mount,
        settings: ui.menu!,
        name: selectedName,
        choose: close,
        change: ui.characters
          ? () => {
              menu.element.hidden = true;
              void pick(true).then(() => {
                if (!controller.signal.aborted) {
                  menu.element.hidden = false;
                  const line = menu.element.querySelector('p');
                  if (line) line.textContent = `Playing as ${selectedName}`;
                }
              });
            }
          : undefined,
      });
      if (ui.rooms?.public)
        rooms = createRoomsScreen({
          mount: menu.element,
          settings: ui.rooms,
          version: data.manifest.version,
          load: () =>
            listPublicRooms(data.manifest.gameId, options.roomsUrl ?? roomsEndpoint(location.href)),
          join: (code) => close({ kind: 'join', code }),
        });
      controller.signal.addEventListener('abort', cancel, { once: true });
    });
  };
  const done = (async () => {
    // A direct room link still chooses a character before taking a seat.
    const initial =
      directStart(options.roomCode) ??
      (options.mode === 'solo' ? { kind: 'solo' as const } : undefined);
    if (initial && !chosen && !(await pick(false))) return;
    await runSessions<StartIntent>({
      choose,
      initial: initial && { ...initial, look },
      boot: async (intent, lifetime) => {
        if (controller.signal.aborted) return 'stop';
        const exited = new Promise<'menu' | 'rejoin' | 'stop'>((resolve) => {
          finish = resolve;
        });
        const session = await startSession(
          {
            ...options,
            look: intent.look,
            mode: intent.kind === 'solo' ? 'solo' : 'online',
            roomCode:
              intent.kind === 'join'
                ? intent.code
                : intent.kind === 'solo'
                  ? undefined
                  : intent.kind,
            onExit: (action, roomCode) => {
              if (action === 'rejoin' && roomCode) {
                Object.assign(intent, { kind: 'join', code: roomCode, look });
              }
              if (action === 'menu') options.onRoom?.(null);
              finish?.(action);
            },
            onLook: (value, name) => {
              if (name || value !== look) selectedName = name ?? characterName(null, value);
              remember(value);
              intent.look = value;
            },
          },
          data,
        );
        lifetime.use(session.dispose);
        if (controller.signal.aborted) finish?.('stop');
        return exited;
      },
      failed: async (error) => {
        if (controller.signal.aborted) return 'stop';
        return new Promise((resolve) => {
          const doc = options.mount.ownerDocument;
          const card = doc.createElement('section');
          card.className = 'gm-card gm-error';
          const message = doc.createElement('p');
          message.textContent = errorModel(error, ui.errors?.causes ?? 5);
          const back = doc.createElement('button');
          back.textContent = 'Back to menu';
          const close = (action: 'menu' | 'stop') => {
            if (action === 'menu') options.onRoom?.(null);
            controller.signal.removeEventListener('abort', cancel);
            card.remove();
            resolve(action);
          };
          const cancel = () => close('stop');
          back.onclick = () => close('menu');
          card.append(message, back);
          options.mount.append(card);
          controller.signal.addEventListener('abort', cancel, { once: true });
        });
      },
    });
  })().finally(() => style.remove());
  // Cleanup failures stop the loop and remain visible; callers can also observe done.
  let fatalCard: HTMLElement | undefined;
  void done.catch((error) => {
    if (controller.signal.aborted) return;
    fatalCard = options.mount.ownerDocument.createElement('section');
    fatalCard.className = 'gm-card gm-error';
    fatalCard.setAttribute('role', 'alert');
    fatalCard.textContent = errorModel(error, ui.errors?.causes ?? 5);
    options.mount.append(style, fatalCard);
  });
  return {
    done,
    dispose: async () => {
      controller.abort();
      finish?.('stop');
      try {
        await done;
      } finally {
        fatalCard?.remove();
        style.remove();
      }
    },
  };
}

async function startSession(
  options: StartOptions,
  data: Awaited<ReturnType<typeof loadPlayerData>>,
) {
  const doc = options.mount.ownerDocument;
  const style = doc.createElement('style');
  style.textContent = styles + gameableTheme + raceCandyTheme;
  const loading = data.settings.ui?.loading ? createLoadingScreen(options.mount) : undefined;
  const bootProgress: LoadingModel = {
    source: 'engine',
    stage: 'Loading engine…',
    ready: false,
    failed: false,
  };
  const status = loading?.element ?? doc.createElement('div');
  status.className = 'gm-card gm-shell-status';
  status.textContent = bootProgress.stage;
  status.setAttribute('role', 'status');
  loading?.render(bootProgress);
  const gameplayMount = doc.createElement('div');
  gameplayMount.className = 'gm-gameplay';
  const hint = doc.createElement('div');
  hint.className = 'gm-hint';
  const warning = doc.createElement('div');
  warning.className = 'gm-card gm-warning';
  warning.hidden = true;
  warning.setAttribute('role', 'status');
  const canvas = doc.createElement('canvas');
  options.mount.append(style, canvas, gameplayMount, hint, warning, status);
  let engine: Engine | undefined;
  let solo: InPageAuthority | undefined;
  let client: RoomClient | undefined;
  let fatal = false;
  let measureBadge: (() => void) | undefined;
  let presentation: ReturnType<typeof createMatchHud> | undefined;
  let lifetime: ReturnType<typeof createSessionLifetime> | undefined;
  const resources = createSession();
  resources.use(() => {
    gameplayMount.remove();
    hint.remove();
    warning.remove();
    canvas.remove();
    status.remove();
    style.remove();
  });
  const failedCharacters = new Set<number>();
  resources.use(() => failedCharacters.clear());
  try {
    const { manifest, bundleUrl, settings, assets } = data;
    assertRuntimeComposition(
      manifest,
      __ENGINE_COMPOSITION__,
      __ENGINE_VERSION__,
      __GUEST_CONTRACT__,
    );
    gameplayMount.dataset.gameableTheme = settings.ui?.theme?.gameplay ?? 'gameable';
    hint.textContent = settings.ui?.hint?.text ?? '';
    if (settings.ui?.theme?.gameplay === 'raceCandy') {
      const font = doc.createElement('link');
      font.rel = 'stylesheet';
      font.href = 'https://fonts.googleapis.com/css2?family=Titan+One&display=swap';
      gameplayMount.append(font);
      await doc.fonts?.load('18px "Titan One"');
    }
    const plan = settingsPlan(settings, options.mode);
    const guest = bundleGuest(bundleUrl, manifest);
    const physicsOptions = { ...settings.physics, wasmUrl: joltWasmUrl };
    if (plan.multiplayer && options.mode === 'solo')
      solo = await startPlaySolo({
        guest,
        guestMemoryLimitBytes: options.guestMemoryLimitBytes,
        definition: plan.definition,
        manifest: assets,
        physicsOptions,
      });
    if (solo) resources.use(() => solo!.stop());
    const srcOf = lookSource({
      get players() {
        return engine?.get('net').players ?? [];
      },
    });
    const loaded = await resolveFeatures(plan.features, {
      characters: characterFeature({
        ...(settings.ui?.characters
          ? { srcOf: plan.multiplayer ? srcOf : () => options.look }
          : {}),
        onLoadFailed: ({ entity }) => failedCharacters.add(entity),
        // A lit game's characters carry their surface directions, so they light evenly.
        ...(settings.lighting && settings.lighting.characters !== false
          ? { extras: { lighting: true } }
          : {}),
      }),
      multiplayer: multiplayerFeature({
        ...(solo ? { connection: solo.connection } : onlineRoomOptions(manifest, options)),
        ...(settings.ui?.characters ? { look: options.look } : {}),
      }),
    });
    const controls = input({
      target: canvas,
      pointerLock: true,
      touch: settings.input?.touch === 'gestures' ? {} : { sticks: 'both' },
      overlay: settings.input?.touch !== 'gestures',
    });
    const modules = [
      controls,
      audio(),
      splat({ meshLightProbes: settings.lighting?.meshProbes !== false }),
      world(),
    ];
    if (plan.physics) {
      const levelCount = assets.assets.filter(
        (a) => a.collider && (a.collider.layer ?? 'static') === 'static',
      ).length;
      modules.push(
        physics({ ...physicsOptions, maxBodies: (physicsOptions.maxBodies ?? 1024) + levelCount }),
      );
    }
    const predictedCourse = plan.physics && plan.predict ? settings.gameplay : undefined;
    if (predictedCourse) modules.push(predictionMovers(predictedCourse, () => engine?.scene));
    const slot = createGameSlot();
    engine = await createEngine({
      canvas,
      manifest: assets,
      modules: [...modules, ...loaded.flatMap((f) => f.modules), slot.module],
      // 'auto' falls back to WebGL where WebGPU is missing (Firefox, older Safari, headless).
      renderer: { backend: 'auto' },
    });
    resources.use(() => engine!.dispose());
    if (plan.physics) await prepareLevel(engine.get('physics'), assets, physicsOptions);
    await showWorldSplats(engine, assets);
    // settings.json's `lighting`: the places relit, the meshes and (below) the characters lit
    // by the same lights. A game without it is drawn as before, as captured.
    const lit = settings.lighting
      ? installSceneLighting(engine, settings.lighting, engine.get('world'))
      : null;
    if (lit) resources.use(lit.dispose);
    if (predictedCourse) installPredictionCourse(engine.get('physics'), predictedCourse);
    const bound = await bindFeatures(loaded, engine);

    const looks = new Map<number, string | undefined>();
    const entities = new Map<number, number>();
    let seenPlayers: unknown;
    const syncLooks = (model = presentation?.current) => {
      if (!plan.multiplayer) return;
      const players = engine!.get('net').players;
      if (players === seenPlayers) return;
      let pending = false;
      for (const seat of looks.keys()) {
        if (players.some((player) => player.id === seat)) continue;
        const entity = entities.get(seat);
        if (entity !== undefined) {
          failedCharacters.delete(entity);
          lifetime?.reset(entity);
        }
        looks.delete(seat);
        entities.delete(seat);
      }
      for (const player of players) {
        const entity = model?.roster.find((row) => row.seat === player.id)?.entity;
        if (looks.has(player.id) && looks.get(player.id) !== player.look) {
          if (entity === undefined) {
            pending = true;
            continue;
          }
          failedCharacters.delete(entity);
          lifetime?.reset(entity);
        }
        if (entity !== undefined) entities.set(player.id, entity);
        else pending = true;
        looks.set(player.id, player.look);
      }
      if (!pending) seenPlayers = players;
    };
    let refreshChange: (() => void) | undefined;
    const characters = bound.get('characters') as CharacterBridge | undefined;
    if (lit && characters) lit.lighting.lightCharacters(characters);
    let adapterOwnsCharacters = false;
    resources.use(() => {
      if (!adapterOwnsCharacters) characters?.dispose();
    });
    if (settings.ui?.hud) {
      lifetime = createSessionLifetime({
        timeoutSeconds: settings.ui.controls?.localLoadTimeoutSeconds ?? 90,
        character: (entity) => {
          if (!plan.features.characters) return 'ready';
          const entry = characters?.entryOf(entity);
          if (entry?.ready) {
            failedCharacters.delete(entity);
            return 'ready';
          }
          if (failedCharacters.has(entity)) return 'failed';
          return entry ? 'loading' : 'missing';
        },
        send: (name, payload) => plan.multiplayer && engine!.get('net').send(name, payload),
      });
      resources.use(() => lifetime!.dispose());
      presentation = createMatchHud({
        mount: gameplayMount,
        hud: settings.ui.hud,
        cueSettings: settings.ui.cues,
        theme: settings.ui.theme?.gameplay,
        controls: settings.ui.controls,
        hint: settings.ui.hint?.text,
        loadingSeconds: settings.gameplay?.match.loadingSeconds ?? 20,
        ready: () => lifetime?.ready(),
        character: (model) => {
          syncLooks(model);
          return lifetime!.character(model);
        },
      });
      resources.use(() => presentation!.dispose());
      const offPresentationFrame = engine.events.on('engine:frame', () => {
        syncLooks();
        lifetime!.frame(presentation!.current);
        presentation!.refresh();
        refreshChange?.();
        if (loading && !fatal) {
          const model = presentation!.current;
          const character = lifetime!.character(model);
          const round = settings.ui?.loading?.roundBarrier && model?.phase === 'loading';
          const showCharacter = settings.ui?.loading?.characterStatus && character === 'loading';
          const source = round ? 'round' : 'character';
          const stage = round
            ? 'Waiting for players…'
            : character === 'failed'
              ? 'Using stand-in character'
              : 'Loading character…';
          const ready = !round && !showCharacter;
          const failed = character === 'failed';
          if (
            bootProgress.source !== source ||
            bootProgress.stage !== stage ||
            bootProgress.ready !== ready ||
            bootProgress.failed !== failed
          ) {
            bootProgress.source = source;
            bootProgress.stage = stage;
            bootProgress.ready = ready;
            bootProgress.failed = failed;
            loading.render(bootProgress);
          }
        }
      });
      resources.use(offPresentationFrame);
    }
    const errors = settings.ui?.errors
      ? createErrorScreen({
          mount: options.mount,
          settings: settings.ui.errors,
          menu: options.onExit ? () => options.onExit?.('menu') : undefined,
        })
      : undefined;
    if (errors) resources.use(() => errors.dispose());
    if (settings.scene && settings.gameplay)
      resources.use(
        installCourseScene(
          engine,
          settings.gameplay,
          settings.scene,
          plan.multiplayer ? () => engine!.get('net').localEntity : undefined,
        ),
      );
    if (settings.ui?.players && settings.gameplay)
      resources.use(
        installPlayerVisuals(
          engine,
          characters,
          () => presentation?.current ?? null,
          settings.gameplay,
          settings.ui.players,
          gameplayMount,
        ),
      );
    const adapter = createEngineAdapter(engine, {
      gameId: data.manifest.gameId,
      soloSaves: !plan.multiplayer,
      maxBodies: physicsOptions.maxBodies,
      warn: settings.ui?.errors?.warnings
        ? (message) => {
            errors?.show(message, 'warning');
            warning.textContent = message;
            warning.hidden = false;
          }
        : undefined,
      modules,
      characters,
      hud: presentation,
      hudContainer: options.mount,
      localPlayer: plan.multiplayer ? () => engine!.get('net').localPlayer : 0,
      thing: (command) => bridge?.handle(command),
    });
    if (predictedCourse)
      wirePredictedCharacter(adapter, engine, characters, () => engine!.get('net').localEntity);
    adapterOwnsCharacters = true;
    let attached = false;
    resources.use(() => {
      if (!attached) adapter.dispose();
    });
    const bridge: WorldBridge = createWorldBridge({
      world: engine.get('world'),
      events: adapter.events,
    });
    resources.use(() => bridge.dispose());
    const sandboxSource = {
      mode: 'wasm' as const,
      ...guest,
      memoryLimitBytes: options.guestMemoryLimitBytes,
      host: createEngineHost(engine, adapter),
    };
    // Opt-in (Phase 12): the solo guest and its physics boot in a stoppable worker.
    // Without the flag the sandbox is created here, exactly as before.
    const guestWorker =
      !plan.multiplayer &&
      new URLSearchParams(doc.defaultView?.location.search).get('guestWorker') === '1';
    const sandbox = guestWorker ? undefined : await createSandbox(sandboxSource);
    resources.use(() => {
      if (!attached) sandbox?.shutdown();
    });
    if (plan.multiplayer && sandbox) {
      const net = engine.get('net');
      const rememberRoom = () => {
        if (options.mode !== 'solo' && net.state === 'joined' && net.room) {
          options.onRoom?.(net.room);
        }
      };
      resources.use(net.onChange(rememberRoom));
      rememberRoom();
      client = await attachRoomClient({
        engine,
        net: engine.get('net'),
        adapter,
        sandbox,
        slot: {
          async attach(loop, ctx) {
            await slot.attach(loop, ctx);
            attached = true;
          },
        },
        room: {
          solo: solo ?? null,
          mode:
            options.mode === 'solo'
              ? { kind: 'solo' }
              : options.roomCode && options.roomCode !== 'new' && options.roomCode !== 'quick'
                ? { kind: 'join', code: options.roomCode }
                : { kind: options.roomCode === 'new' ? 'new' : 'quick' },
        },
        loop: {
          entityBase: settings.world.maxEntities ?? 4096,
          predict: plan.predict,
          maxBodies: physicsOptions.maxBodies,
        },
        badge: { actions: false, page: options.roomPage, copy: options.copyLink },
        onDead: (error) => {
          fatal = true;
          if (errors) {
            errors.show(error ?? new Error('Game stopped'), 'fatal');
            status.hidden = true;
            return;
          }
          status.hidden = false;
          status.textContent = errorModel(
            error ?? new Error('Game stopped'),
            settings.ui?.errors?.causes ?? 5,
          );
          if (options.onExit) {
            const back = doc.createElement('button');
            back.textContent = 'Back to menu';
            back.onclick = () => options.onExit?.('menu');
            status.append(back);
          }
          status.className = 'gm-card gm-error';
          options.mount.append(status);
        },
      });
      resources.use(() => client!.dispose());
      const badge = doc.querySelector<HTMLElement>('.aos-room');
      if (badge && presentation) {
        const measure = () =>
          presentation!.element.style.setProperty(
            '--race-badge-bottom',
            `${badge.getBoundingClientRect().bottom}px`,
          );
        const observer =
          typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(measure);
        resources.use(() => {
          observer?.disconnect();
          doc.defaultView?.removeEventListener('resize', measure);
        });
        measureBadge = measure;
        observer?.observe(badge);
        doc.defaultView?.addEventListener('resize', measure);
        measure();
      }
    } else {
      await slot.attach(
        createHostLoop(engine, sandbox ?? sandboxSource, adapter, {
          guestWorker,
          workerPhysics: physicsOptions,
          maxBodies: physicsOptions.maxBodies,
          onDead: (error) => {
            status.textContent = error?.message ?? 'Game stopped';
            status.className = 'gm-card gm-error';
            options.mount.append(status);
          },
        }),
        engine.ctx,
      );
      attached = true;
    }
    if (options.onExit) {
      const actions = doc.createElement('div');
      actions.className = 'gm-card gm-session-actions';
      let closePicker: (() => void) | undefined;
      if (settings.ui?.actions?.includes('leave')) {
        const leave = doc.createElement('button');
        leave.textContent = 'Leave';
        leave.onclick = (event) => {
          event.stopPropagation();
          options.onExit?.('menu');
        };
        (doc.querySelector('.aos-room') ?? actions).append(leave);
        resources.use(() => leave.remove());
        measureBadge?.();
      }
      if (
        settings.ui?.characters &&
        settings.ui.actions?.includes('change-character') &&
        plan.multiplayer
      ) {
        const change = doc.createElement('button');
        change.textContent = 'Change character';
        let picker: AbortController | undefined;
        refreshChange = () => {
          const model = presentation?.current;
          let me;
          if (model)
            for (const seat of model.roster)
              if (seat.seat === model.me) {
                me = seat;
                break;
              }
          change.hidden = !canChangeCharacter(model?.phase, me?.ready, me?.spectator);
          if (change.hidden) picker?.abort();
        };
        refreshChange();
        change.onclick = () => {
          if (change.hidden || picker) return;
          doc.exitPointerLock?.();
          picker = new AbortController();
          void openCharacterScreen({
            mount: options.mount,
            settings: settings.ui!.characters!,
            load: options.loadCharacters?.bind(undefined, true),
            openStudio: options.openStudio,
            previous: options.look,
            overlay: true,
            signal: picker.signal,
          }).then((choice) => {
            picker = undefined;
            const model = presentation?.current;
            let me;
            if (model)
              for (const seat of model.roster)
                if (seat.seat === model.me) {
                  me = seat;
                  break;
                }
            if (
              choice.kind === 'use' &&
              canChangeCharacter(model?.phase, me?.ready, me?.spectator)
            ) {
              options.look = choice.look;
              options.onLook?.(choice.look, choice.name);
              engine!.get('net').setLook(choice.look);
              try {
                if (choice.look)
                  localStorage.setItem(settings.ui!.characters!.storageKey, choice.look);
                else localStorage.removeItem(settings.ui!.characters!.storageKey);
              } catch {
                /* Optional storage. */
              }
            }
          });
        };
        closePicker = () => picker?.abort();
        resources.use(closePicker);
        (presentation?.element.querySelector('.gm-control-actions') ?? actions).append(change);
        resources.use(() => change.remove());
      }
      if (actions.childElementCount) options.mount.append(actions);
      resources.use(() => actions.remove());
      if (settings.ui?.connection && plan.multiplayer) {
        const connection = createConnectionScreen({
          mount: options.mount,
          settings: settings.ui.connection,
          net: engine.get('net'),
          allowRejoin: settings.ui.session?.rejoin ?? false,
          menu: () => options.onExit?.('menu'),
          rejoin: () => {
            const net = engine!.get('net');
            const own = net.players.find((player) => player.id === net.localPlayer);
            options.onLook?.(own ? own.look : options.look);
            options.onExit?.('rejoin', net.room ?? undefined);
          },
          closeLobby: () => {
            closePicker?.();
            if (presentation) presentation.element.hidden = true;
            actions.hidden = true;
          },
        });
        resources.use(() => connection.dispose());
      }
    }
    const lockPointer = () => {
      if (!doc.querySelector('[aria-modal="true"]')) controls.service?.requestPointerLock();
    };
    const locked = () => {
      if (doc.pointerLockElement === canvas) hint.hidden = true;
    };
    doc.addEventListener('pointerlockchange', locked);
    resources.use(() => doc.removeEventListener('pointerlockchange', locked));
    canvas.addEventListener('click', lockPointer);
    resources.use(() => canvas.removeEventListener('click', lockPointer));
    resources.use(
      pageWatchdog(doc.defaultView!, doc, (error) => {
        engine?.stop();
        status.textContent = error.message;
        status.className = 'gm-card gm-error';
        options.mount.append(status);
      }),
    );
    resources.use(() => engine!.stop());
    engine.start();
    if (loading) {
      bootProgress.ready = true;
      loading.render(bootProgress);
      status.classList.add('gm-loading-status');
    } else status.remove();
    return { engine, dispose: () => resources.dispose() };
  } catch (error) {
    await resources.dispose();
    if (!options.onExit) {
      status.className = 'gm-card gm-error';
      status.textContent = error instanceof Error ? error.message : String(error);
      options.mount.append(style, status);
    }
    throw error;
  }
}
