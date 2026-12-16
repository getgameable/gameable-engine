import type { Engine } from 'gameable/core';
import { startGame } from 'gameable/host';
import {
  framingFor,
  playCameraFor,
  type CharacterBridge,
  type CharacterBridgeEntry,
} from 'gameable/host/characters';
import { advanceArrival, arrive, type Arrival } from './arrival';
import cast from './cast.json';
import { createUi } from './ui';
import type { ActionHud } from './hud';
import type { ActionReport } from './host-report';
import type { ActionXr } from './xr';
import type { Room } from './room';
import { createLoadingScreen } from './loading';
import { WEAPON_JOINT, WEAPON_OFFSET, weaponObject, type WeaponKind } from './weapons';
import levelDocument from './level.json';
const HERO_SPACING = Number(
  levelDocument.actors.find((actor) => actor.name === 'selector')?.props?.spacing ?? 1.25,
);
const ROW_FITS_UP_TO = 1.3;
const MAX_ENTITY = 256;
interface FrameOptions {
  engine: Engine;
  characters: CharacterBridge;
  report: ActionReport;
  headset: ActionXr | null;
  room: Room;
  loading: ReturnType<typeof createLoadingScreen>;
  touch: boolean;
  webgpu: boolean;
  hudModel: () => ActionHud | null;
  tell: (line: string) => void;
  canvas: HTMLCanvasElement;
}
export function bindHostFrame({
  engine,
  characters,
  report,
  headset,
  room,
  loading,
  touch,
  webgpu,
  hudModel,
  tell,
  canvas,
}: FrameOptions): void {
  const entries = new Map<
    number,
    { index: number; entry: CharacterBridgeEntry; arrival: Arrival | null; framed: boolean }
  >();
  const moments: Record<string, string> = {
    'gate-cleared': 'The risen fall. The bell tolls once beyond the doors.',
    'level-end': 'Through the broken doors: the nave waits.',
  };
  const ui = createUi(
    cast.heroes.map((h) => ({ name: h.name, line: h.line })),
    (line) => {
      if (line === 'choose') void startGame({ reason: 'player' });
      else tell(line);
    },
    moments,
  );
  ui.hint(touch);
  window.addEventListener('keydown', (event) => {
    if (report.phase === 'select' && (event.code === 'Enter' || event.code === 'Space'))
      void startGame({ reason: 'player' });
  });
  let pressX = 0;
  let pressY = 0;
  canvas.addEventListener('pointerdown', (event) => {
    pressX = event.clientX;
    pressY = event.clientY;
  });
  canvas.addEventListener('pointerup', (event) => {
    if (
      report.phase === 'select' &&
      Math.hypot(event.clientX - pressX, event.clientY - pressY) < 12
    )
      void startGame({ reason: 'player' });
  });

  tell(`setup:${String(cast.heroes.length)},${touch ? 1 : 0}`);
  // The body framing from a hero's own measures (the studio's 35 mm lens), in its own frame,
  // backed away so the whole row fits when the screen is wide enough for that (a desk, a
  // tablet sideways); on a narrow screen the hero in focus keeps its full size and the
  // others wait at the sides. Sent as the hero stands, and again when the screen changes.
  const sendFrame = (index: number, entry: CharacterBridgeEntry): void => {
    const m = entry.measures;
    if (!m) return;
    const aspect = innerWidth / Math.max(1, innerHeight);
    const f = framingFor('body', m, aspect);
    const rowHalf = (HERO_SPACING * (cast.heroes.length - 1)) / 2 + m.width / 2 + 0.3;
    const halfH = Math.atan(Math.tan((f.fovDeg / 2) * (Math.PI / 180)) * aspect);
    const needed = rowHalf / Math.tan(halfH);
    const reach = Math.hypot(f.eye[0], f.eye[2]);
    const scale = needed > reach && needed <= reach * ROW_FITS_UP_TO ? needed / reach : 1;
    const eye = [f.eye[0] * scale, f.eye[1], f.eye[2] * scale];
    tell(
      `frame:${String(index)},${eye.map((n) => n.toFixed(3)).join(',')},${f.target.map((n) => n.toFixed(3)).join(',')},${f.fovDeg.toFixed(2)}`,
    );
  };
  const aspect = (): void => {
    tell(`aspect:${(innerWidth / Math.max(1, innerHeight)).toFixed(3)}`);
    for (const [e, h] of entries) {
      const entry = characters.entryOf(e);
      if (entry?.ready) sendFrame(h.index, entry);
    }
  };
  aspect();
  window.addEventListener('resize', aspect);

  if (!webgpu) {
    ui.fail(
      'This browser cannot draw the heroes in 3D (it has no WebGPU). The sample characters stand in.',
    );
  }

  // Each hero as it stands: its framing from its own measures to the game, its arrival, its weapon.
  let playSent = false;
  let lastPhase = '';
  // Every character as it stands: a soldier takes its colour (sent once its model is there:
  // a colour sent at the spawn is lost on a model still loading).
  // An entity id is given back the moment its character despawns (a soldier takes a hero's);
  // the frame without an entry in between resets what the page knows of that id. A soldier's
  // colour is sent until the bridge says it repainted (its model arrives a little after
  // `ready`).
  const painted = new Set<number>();
  const findCharacters = (): void => {
    for (let e = 1; e <= MAX_ENTITY; e += 1) {
      const entry = characters.entryOf(e);
      if (entry === null) {
        painted.delete(e);
        entries.delete(e);
        continue;
      }
      if (entry.ready && entry.bundleId === 'char.soldier' && !painted.has(e)) {
        const done =
          characters.setMaterialParam?.(e, 'color', {
            tag: 'color',
            val: { r: 0.22, g: 0.2, b: 0.21, a: 1 },
          }) ?? true;
        if (done) painted.add(e);
      }
      if (entries.has(e) || !entry.bundleId.startsWith('char.hero.')) continue;
      const index = cast.heroes.findIndex((h) => `char.hero.${h.id}` === entry.bundleId);
      if (index < 0) continue;
      entries.set(e, { index, entry, arrival: null, framed: false });
      const hero = report.heroes[index];
      if (hero) hero.entity = e;
    }
  };

  const offFrame = engine.events.on('engine:frame', ({ dtReal }) => {
    ui.render(hudModel());
    findCharacters();
    const dt = Math.min(0.1, dtReal);
    for (const [e, h] of entries) {
      const entry = characters.entryOf(e);
      if (entry === null) continue;
      if (h.arrival !== null) advanceArrival(h.arrival, dt);
      if (h.framed || !entry.ready) continue;
      h.framed = true;
      const hero = report.heroes[h.index];
      if (hero) {
        hero.drawn = true;
        hero.measures = entry.measures;
      }
      report.firstHeroMs ??= Math.round(performance.now());
      sendFrame(h.index, entry);
      tell(`drawn:${String(h.index)}`);
      // The arrival: the hero forms out of its own points (an exported character only).
      if (entry.splat && entry.measures) {
        h.arrival = arrive(entry.splat, entry.measures.stature, entry.measures.width);
      }
      // The weapon, hung on the hand by the core.
      const kind = (cast.heroes[h.index]?.weapon ?? 'sword') as WeaponKind;
      characters.attach(e, WEAPON_JOINT, weaponObject(kind), WEAPON_OFFSET);
      if (h.index === (hudModel()?.focus ?? 0)) {
        loading.done();
        report.readyMs ??= Math.round(performance.now());
      }
    }
    // The chosen hero: the play camera from its own measures, and its full copy first in the order.
    const phase = hudModel()?.phase ?? 'select';
    if (phase !== lastPhase) {
      lastPhase = phase;
      report.phase = phase;
      // The headset or room view follows the phase: the heroes' row, then the room on the table.
      headset?.phaseChanged();
    }
    report.focus = hudModel()?.focus ?? 0;
    if (phase === 'play' && !playSent) {
      const chosen = [...entries.values()].find((h) => h.index === report.focus);
      const m = chosen ? characters.entryOf(chosen.entry.entity)?.measures : null;
      if (m) {
        const p = playCameraFor(m);
        tell(
          `play:${p.up.toFixed(3)},${p.back.toFixed(3)},${p.pitchDeg.toFixed(2)},${p.fovDeg.toFixed(2)}`,
        );
        playSent = true;
      } else if (chosen) {
        playSent = true;
      }
      if (chosen) characters.loading?.setOrder([chosen.entry.bundleId]);
    }
  });

  window.addEventListener(
    'pagehide',
    () => {
      offFrame();
      room.dispose();
      ui.dispose();
      void engine.dispose();
    },
    { once: true },
  );
}
