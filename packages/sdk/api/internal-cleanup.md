# SDK internal export cleanup

Removed root bindings: `prefabRegistry`, `configureEcs`, `resetBuiltinStores`, `commandPoolSize`, `getActiveRuntime`, `requireRuntime`, `setActiveRuntime`, `HudState`, `LookState`, `MutableGamepad`, `RuntimeState`, `setLogSink`, `setRandomSource`, `LogSink`. The prelude subpath also loses `setLogSink`, `setRandomSource`, and `LogSink`. Prelude implementation and runtime injection remain in the unexported `preludeRuntime.ts` module. Reachable state types remain available through signatures such as `Guest.state`; they lose their named root binding.

For **each** symbol above this reference search returned no matches outside SDK internals:

```sh
for symbol in prefabRegistry configureEcs resetBuiltinStores commandPoolSize getActiveRuntime requireRuntime setActiveRuntime HudState LookState MutableGamepad RuntimeState setLogSink setRandomSource LogSink; do
  rg -n -w "$symbol" packages templates examples fixtures tests tools \
    --glob '*.{ts,mjs}' --glob '!**/sdk/**' \
    --glob '!**/gameable/src/**' --glob '!**/generated/**'
done
```

A separate search of `packages/gameable/src` and `packages/gameable/entries.mjs` also returned no named references. The umbrella re-exports the SDK with `export *`. SDK internal references import backing modules directly. Retained `activeRuntime` because FPS, third-person, action and frozen race game scripts use it; retained `resetPrefabRegistry` because `packages/net/src/client/thirdPerson.prediction.test.ts` imports it.

Every removed report line (including blank/comment lines), in diff order:

```text
- `HudState`: type
- `LogSink`: type
- `LookState`: type
- `MutableGamepad`: type
- `RuntimeState`: type
- `commandPoolSize`: value
- `configureEcs`: value
- `getActiveRuntime`: value
- `prefabRegistry`: value
- `requireRuntime`: value
- `resetBuiltinStores`: value
- `setActiveRuntime`: value
- `setLogSink`: value
- `setRandomSource`: value
export function commandPoolSize(): number;

// @public

// @public
export function configureEcs(n: number): void;
export function getActiveRuntime(): RuntimeState | null;

// @public

// @public
export interface HudState {
    last: Record<string, unknown> | null;
    pending: string | undefined;
}
export type LogSink = (level: LogLevel, msg: string) => void;

// @public
}

// @public
export interface LookState {
    pitch: number;
    sensitivity: number;
    yaw: number;
}

// @public
export interface MutableGamepad {
    axes: Float32Array;
    buttons: number;
    connected: boolean;
    index: number;
    pressed: number;
    released: number;
export function prefabRegistry(): readonly PrefabDef[];

// @public

// @public
export function requireRuntime(): RuntimeState;

// @public
export function resetBuiltinStores(): void;
export interface RuntimeState {
    assetDescs: Map<number, AssetDesc | null>;
    assetIds: Map<string, number>;
    bodyIndex: BodyIndex;
    camera: CameraState;
    carryCommands: boolean;
    commands: NetCommandBuffer;
    config: GameConfig;
    contacts: readonly Contact[];
    control: InputLanes['control'];
    dead: boolean;
    dt: number;
    elapsed: number;
    events: readonly GameEvent[];
    failures: number;
    focused: boolean;
    frame: number;
    gamepadCount: number;
    gamepads: MutableGamepad[];
    hasControl: boolean;
    host: HostApi;
    hud: HudState;
    initialised: boolean;
    initialPitch: number;
    inputLanes: InputLanes;
    keysDown: Uint32Array;
    keysPressed: Uint32Array;
    keysReleased: Uint32Array;
    localCommands: NetCommandBuffer;
    look: LookState;
    madeWorld: WorldList | null;
    mods: InputMods;
    mouse: MouseState;
    net: NetConfig;
    nextBody: number;
    nextSound: number;
    packer: TransformPacker;
    player: number;
    players: PlayerTable;
    rng: Rng;
    world: object;
}

// @public

// @public
export function setActiveRuntime(next: RuntimeState | null): RuntimeState | null;
export function setLogSink(next: LogSink | null): void;

// @public

// @public
export function setRandomSource(next: (() => number) | null): void;
- `LogSink`: type
- `setLogSink`: value
- `setRandomSource`: value

// @public
export type LogSink = (level: LogLevel, msg: string) => void;

// @public
export function setLogSink(next: LogSink | null): void;

// @public
export function setRandomSource(next: (() => number) | null): void;
```

No report lines were added.
