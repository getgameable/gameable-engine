import type { EditorViewportController } from './controller';

/** A viewport command exposed to the shell as well as the keyboard. */
export interface EditorCommand {
  readonly id: string;
  readonly label: string;
  readonly defaultKey: string | null;
}
const BASE: readonly EditorCommand[] = [
  { id: 'focus', label: 'Frame selected', defaultKey: 'F' },
  { id: 'frameAll', label: 'Frame all', defaultKey: 'Home' },
  { id: 'game', label: 'Game view', defaultKey: 'G' },
  { id: 'hide', label: 'Hide selected', defaultKey: 'H' },
  { id: 'show', label: 'Show selected', defaultKey: 'Ctrl+H' },
  { id: 'showAll', label: 'Show all', defaultKey: 'Shift+H' },
  { id: 'isolate', label: 'Isolate selected', defaultKey: null },
  { id: 'eject', label: 'Eject pilot', defaultKey: 'F8' },
  { id: 'view.wireframe', label: 'Wireframe', defaultKey: 'Alt+2' },
  { id: 'view.unlit', label: 'Unlit', defaultKey: 'Alt+3' },
  { id: 'view.lit', label: 'Lit', defaultKey: 'Alt+4' },
  { id: 'view.detailLighting', label: 'Detail lighting', defaultKey: 'Alt+5' },
  { id: 'view.lightingOnly', label: 'Lighting only', defaultKey: 'Alt+6' },
  { id: 'view.collision', label: 'Collision', defaultKey: null },
];
const EXTRA: EditorCommand[] = [
  ...(
    [
      'reflectionOverride',
      'clay',
      'frontBackFace',
      'randomColor',
      'vertexColors',
      'basecolor',
      'normal',
      'depth',
      'overdraw',
    ] as const
  ).map((mode) => ({
    id: `view.${mode}`,
    label: mode === 'overdraw' ? 'Mesh overdraw (additive approximation)' : mode,
    defaultKey: null,
  })),
  { id: 'createCamera', label: 'Create camera here', defaultKey: null },
  { id: 'pilot', label: 'Pilot selected actor', defaultKey: null },
  { id: 'selectPilot', label: 'Select piloted actor', defaultKey: null },
  { id: 'focusAndClip', label: 'Frame and clip selected', defaultKey: null },
  { id: 'bookmarks.clearAll', label: 'Clear all bookmarks', defaultKey: null },
  { id: 'bookmarks.compact', label: 'Compact bookmarks', defaultKey: null },
  ...(['perspective', 'top', 'bottom', 'front', 'back', 'left', 'right'] as const).map((view) => ({
    id: `projection.${view}`,
    label: view,
    defaultKey: null,
  })),
];
const BOOKMARKS: EditorCommand[] = [];
for (let slot = 0; slot < 10; slot += 1) {
  BOOKMARKS.push(
    {
      id: `bookmark.set.${String(slot)}`,
      label: `Set bookmark ${String(slot)}`,
      defaultKey: `Ctrl+${String(slot)}`,
    },
    {
      id: `bookmark.jump.${String(slot)}`,
      label: `Jump to bookmark ${String(slot)}`,
      defaultKey: String(slot),
    },
  );
}
/** The default bindings, with null for commands without a sensible binding. */
export const EDITOR_COMMANDS: readonly EditorCommand[] = [...BASE, ...EXTRA, ...BOOKMARKS];

/** Dispatch only known commands while editing. */
export function runEditorCommand(editor: EditorViewportController, id: string): boolean {
  if (!editor.active || !EDITOR_COMMANDS.some((command) => command.id === id)) return false;
  switch (id) {
    case 'focus':
      editor.focus();
      break;
    case 'frameAll':
      editor.frameAll();
      break;
    case 'game':
      editor.showFlags.toggle('game');
      break;
    case 'hide':
      editor.hide();
      break;
    case 'show':
      editor.show();
      break;
    case 'showAll':
      editor.showAll();
      break;
    case 'isolate':
      editor.isolate();
      break;
    case 'eject':
      editor.eject();
      break;
    case 'createCamera':
      editor.createCamera();
      break;
    case 'pilot':
      if (editor.selected !== null) editor.pilot(editor.selected);
      break;
    case 'selectPilot':
      editor.select(editor.piloted);
      break;
    case 'focusAndClip': {
      const previous = editor.clipToSelectionOnFocus;
      editor.clipToSelectionOnFocus = true;
      try {
        editor.focus();
      } finally {
        editor.clipToSelectionOnFocus = previous;
      }
      break;
    }
    case 'bookmarks.clearAll':
      editor.bookmarks.clearAll();
      break;
    case 'bookmarks.compact':
      editor.bookmarks.compact();
      break;
    case 'view.wireframe':
      editor.viewMode.set('wireframe');
      break;
    case 'view.unlit':
      editor.viewMode.set('unlit');
      break;
    case 'view.lit':
      editor.viewMode.set('lit');
      break;
    case 'view.lightingOnly':
      editor.viewMode.set('lightingOnly');
      break;
    case 'view.collision':
      editor.viewMode.set('collision');
      break;
    default: {
      if (id.startsWith('view.')) {
        editor.viewMode.set(id.slice(5) as import('./viewModes').EditorViewMode);
        break;
      }
      if (id.startsWith('projection.')) {
        editor.orthoView(id.slice('projection.'.length) as import('./ortho').EditorView);
        break;
      }
      const slot = Number(id.slice(-1));
      if (id.startsWith('bookmark.set.')) editor.bookmarks.set(slot);
      else editor.bookmarks.jump(slot);
    }
  }
  return true;
}

/** Convert a physical key to the command table's chord, ignoring repeats. */
export function commandForKey(event: KeyboardEvent): string | null {
  if (event.repeat || event.metaKey) return null;
  const code = event.code;
  const key = code.startsWith('Key')
    ? code.slice(3)
    : code.startsWith('Digit')
      ? code.slice(5)
      : code;
  const chord = `${event.ctrlKey ? 'Ctrl+' : ''}${event.altKey ? 'Alt+' : ''}${event.shiftKey ? 'Shift+' : ''}${key}`;
  return EDITOR_COMMANDS.find((command) => command.defaultKey === chord)?.id ?? null;
}
