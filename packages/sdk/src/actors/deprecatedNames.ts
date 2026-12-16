/** Legacy spellings are resolved here, without adding catalog entries. */
type NameKind = 'actor' | 'component' | 'property';
const deprecatedNames: Readonly<Record<string, readonly [NameKind, string]>> = {
  KillZVolume: ['actor', 'KillVolume'],
  PainCausingVolume: ['actor', 'DamageVolume'],
  NavMeshBoundsVolume: ['actor', 'NavigationBounds'],
  NavModifierVolume: ['actor', 'NavigationModifier'],
  NavLinkProxy: ['actor', 'NavigationLink'],
  ExponentialHeightFog: ['actor', 'HeightFog'],
  NiagaraActor: ['actor', 'ParticleEffect'],
  TextRenderActor: ['actor', 'WorldText'],
  StaticMeshActor: ['actor', 'MeshActor'],
  RadialForceActor: ['actor', 'ForceField'],
  PhysicsConstraintActor: ['actor', 'PhysicsJoint'],
  DefaultPawn: ['actor', 'FlyingPawn'],
  SpectatorPawn: ['actor', 'Spectator'],
  WorldSettings: ['actor', 'LevelSettings'],
  niagaraComponent: ['component', 'particleEffect'],
  textRender: ['component', 'worldText'],
  widgetComponent: ['component', 'worldWidget'],
  abilitySystem: ['component', 'abilities'],
  pawnSensing: ['component', 'senses'],
  interpToMovement: ['component', 'waypointMovement'],
  floatingPawnMovement: ['component', 'flyingMovement'],
  springArm: ['component', 'cameraArm'],
  childActor: ['component', 'attachedActor'],
  physicsConstraint: ['component', 'physicsJoint'],
  killZ: ['property', 'killHeight'],
};
const warned = new Set<string>();

/**
 * Resolve a renamed spelling and warn once for the lifetime of this guest.
 *
 * @param name Supplied spelling.
 * @param kind Name category to resolve.
 * @param warn Whether to emit deprecation warnings.
 * @returns Canonical spelling.
 */
function resolveName(name: string, kind: NameKind, warn = true): string {
  const entry = Object.hasOwn(deprecatedNames, name) ? deprecatedNames[name] : undefined;
  if (entry === undefined || entry[0] !== kind) return name;
  const replacement = entry[1];
  if (warn && !warned.has(name)) {
    warned.add(name);
    console.warn(`${name} renamed to ${replacement}`);
  }
  return replacement;
}

/**
 * Resolve a legacy actor class name.
 *
 * @param name Supplied class name.
 * @param warn Whether to emit deprecation warnings.
 * @returns Canonical class name.
 */
export function resolveActorName(name: string, warn = true): string {
  return resolveName(name, 'actor', warn);
}

/**
 * Resolve a legacy component factory name.
 *
 * @param name Supplied factory name.
 * @returns Canonical factory name.
 */
export function resolveComponentName(name: string): string {
  return resolveName(name, 'component');
}

/**
 * Normalize legacy level settings without changing the caller's document.
 *
 * @param className Actor class name.
 * @param props Supplied level properties.
 * @param warn Whether to emit deprecation warnings.
 * @returns Canonical properties.
 */
export function resolveLevelProps(
  className: string,
  props: Record<string, unknown>,
  warn = true,
): Record<string, unknown> {
  if (resolveActorName(className, warn) !== 'LevelSettings') return props;
  const renamed = Object.keys(props).filter((key) => resolveName(key, 'property', warn) !== key);
  if (renamed.length === 0) return props;
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(props)) {
    const replacement = resolveName(key, 'property', warn);
    if (replacement === key) result[key] = value;
    else if (!Object.hasOwn(props, replacement)) result[replacement] = value;
  }
  return result;
}

/** Clear warning history when a new guest run begins. */
export function resetDeprecatedWarnings(): void {
  warned.clear();
}
