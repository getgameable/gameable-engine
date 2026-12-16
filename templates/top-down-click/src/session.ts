/** Features available to this single-player host page. */
import type { FeatureTable } from 'gameable/core';
import { characterFeature } from 'gameable/character/features';
export function pageFeatures(): FeatureTable {
  return { characters: characterFeature() };
}
