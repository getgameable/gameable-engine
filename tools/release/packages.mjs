/**
 * Release inventory for every npm workspace. `publish` is the explicit allow-list;
 * never infer publication from a manifest's absence of `private`.
 *
 * Only the core cohort shares a version. Every other cohort is a singleton,
 * including multiplayer and character modules: category does not couple versions.
 * Tooling includes the migration umbrella; asset packs have their own category.
 * Apps (templates, examples, fixtures) never publish. Build/pack readiness is
 * verified separately before release; this inventory does not perform publishing.
 */
export const packages = [
  {
    name: '@gameable/core',
    path: 'packages/core',
    cohort: 'core',
    category: 'core',
    publish: true,
  },
  { name: '@gameable/sdk', path: 'packages/sdk', cohort: 'core', category: 'core', publish: true },
  {
    name: '@gameable/wasm-host',
    path: 'packages/wasm-host',
    cohort: 'core',
    category: 'core',
    publish: true,
  },
  {
    name: '@gameable/assets',
    path: 'packages/assets',
    cohort: 'core',
    category: 'core',
    publish: true,
  },
  {
    name: '@gameable/input',
    path: 'packages/input',
    cohort: 'core',
    category: 'core',
    publish: true,
  },
  {
    name: '@gameable/audio',
    path: 'packages/audio',
    cohort: 'core',
    category: 'core',
    publish: true,
  },
  {
    name: '@gameable/physics-jolt',
    path: 'packages/physics-jolt',
    cohort: 'core',
    category: 'core',
    publish: true,
  },
  {
    name: '@gameable/splat',
    path: 'packages/splat',
    cohort: 'core',
    category: 'core',
    publish: true,
  },
  ...[
    'game-host',
    'net',
    'rooms',
    'character',
    'animation',
    'conversation',
    'voice',
    'bundle',
    'presentation',
    'xr',
    'vfx',
    'screens',
    'world',
  ].map((name) => ({
    name: `@gameable/${name}`,
    path: `packages/${name}`,
    cohort: `@gameable/${name}`,
    category: 'optional',
    publish: true,
  })),
  ...['cli', 'vite-plugin-gameable', 'test-harness'].map((name) => ({
    name: `@gameable/${name}`,
    path: `packages/${name}`,
    cohort: `@gameable/${name}`,
    category: 'tooling',
    publish: true,
  })),
  {
    name: 'create-gameable',
    path: 'packages/create-gameable',
    cohort: 'create-gameable',
    category: 'tooling',
    publish: true,
  },
  // Retain the umbrella's exports during migration; thinning its build is later work.
  {
    name: 'gameable',
    path: 'packages/gameable',
    cohort: 'gameable',
    category: 'tooling',
    publish: true,
  },
  ...['assets-placeholder', 'assets-aosrig', 'assets-aam'].map((name) => ({
    name: `@gameable/${name}`,
    path: `packages/${name}`,
    cohort: `@gameable/${name}`,
    category: 'asset-pack',
    publish: true,
  })),
  // Keep the bundled adapter private tooling until its dependency contract migrates.
  {
    name: '@gameable/gameable-character',
    path: 'packages/gameable-character',
    cohort: '@gameable/gameable-character',
    category: 'tooling',
    publish: false,
  },
  ...[
    'action',
    'action-rpg',
    'arcade-board',
    'ball-sport',
    'blank',
    'empty',
    'fps',
    'golf',
    'hangout-roleplay',
    'horror',
    'horror-coop',
    'kart',
    'life-sim',
    'off-road',
    'party-arena',
    'platformer',
    'puzzle-grid',
    'race',
    'side-scroller',
    'strategy',
    'survival-craft',
    'third-person',
    'top-down',
    'top-down-click',
    'tycoon',
    'visit',
    'vr',
  ].map((name) => ({
    name: `@gameable/template-${name}`,
    path: `templates/${name}`,
    cohort: `@gameable/template-${name}`,
    category: 'app',
    publish: false,
  })),
  ...[
    'character-showcase',
    'creature-lab',
    'fight-kit',
    'forming',
    'hair-lab',
    'hollow-reign-xr',
    'millennial',
    'play',
    'reading-monster',
    'relight-lab',
    'rhythm',
    'splat-bake',
    'splat-viewer',
    'three-character',
    'trivia',
    'wasm-hello',
    'webgl-lab',
    'world-walk',
  ].map((name) => ({
    name: `@gameable/example-${name}`,
    path: `examples/${name}`,
    cohort: `@gameable/example-${name}`,
    category: 'app',
    publish: false,
  })),
  ...['arena-game', 'tiny-game'].map((name) => ({
    name: `@gameable/fixture-${name}`,
    path: `fixtures/${name}`,
    cohort: `@gameable/fixture-${name}`,
    category: 'app',
    publish: false,
  })),
];

/** Core has no optional integration exceptions. */
export const ALLOWED_TODAY = [];

/** Publication consumers must use this list, including when world is nonprivate. */
export const publishPackages = packages.filter((pkg) => pkg.publish);

/**
 * What goes to public npm: `gameable`, `create-gameable` and the packages `gameable` installs
 * beside itself. `gameable` carries the code of every other engine package, and the templates
 * import only `gameable`, so the rest stay on the private registry. graph.test.mjs keeps the
 * list closed: nothing in it, and no template, may need an engine package outside it.
 */
const PUBLIC_NPM = new Set([
  '@gameable/assets',
  '@gameable/core',
  '@gameable/sdk',
  '@gameable/vfx',
  'gameable',
  'create-gameable',
]);
export const publicPackages = publishPackages.filter(({ name }) => PUBLIC_NPM.has(name));

/**
 * The environment variable naming the private registry, the only one a `privateRegistry`
 * package may be published to. Unset, such a package is neither packed for upload nor published.
 */
export const PRIVATE_REGISTRY_ENV = 'GAMEABLE_PRIVATE_REGISTRY';
