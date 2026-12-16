/** Public notes contain reviewed prose and package versions, never git metadata. */
export function getReleaseLine(changeset) {
  return `- ${changeset.summary.trim().replaceAll('\n', '\n  ')}`;
}

/** Dependency notes use registry-neutral package names and exact versions. */
export function getDependencyReleaseLine(_changesets, dependencies) {
  if (dependencies.length === 0) return '';
  return `- Updated dependencies:\n${dependencies
    .map(({ name, newVersion }) => `  - ${name}@${newVersion}`)
    .join('\n')}`;
}
