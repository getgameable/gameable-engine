export interface LoadingModel {
  source: 'bundle' | 'engine' | 'character' | 'round';
  stage: string;
  loaded?: number;
  total?: number;
  ready: boolean;
  failed: boolean;
}
/**
 * Keep byte progress and authoritative round loading as distinct sources.
 *
 * @param model Loading source, stage, outcome and optional byte counters.
 * @returns Loading state with normalized byte progress when available.
 */
export function loadingModel(model: LoadingModel) {
  return {
    ...model,
    progress:
      model.total && model.loaded !== undefined
        ? Math.min(1, Math.max(0, model.loaded / model.total))
        : undefined,
  };
}
