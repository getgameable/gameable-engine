import type { EngineComposition } from '@gameable/bundle';

export function buildPlayer(output?: string): Promise<{
  engineDir: string;
  version: string;
  composition: EngineComposition;
}>;
