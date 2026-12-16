/** Semantic match phases carried in the HUD namespace. */
export type MatchPhase = 'lobby' | 'loading' | 'countdown' | 'racing' | 'results';
/** One occupied or spectator seat in an authority-produced roster. */
export interface MatchSeat {
  seat: number;
  entity: number;
  name: string;
  ready: boolean;
  loaded: boolean;
  place: number;
  spectator: boolean;
}
/** Bounded private-seat cue history; sequence is monotonic across seat replacement. */
export interface MatchCue {
  sequence: number;
  sound:
    | 'readyOn'
    | 'readyOff'
    | 'tick'
    | 'go'
    | 'fall'
    | 'respawn'
    | 'checkpoint'
    | 'finish'
    | 'bump'
    | 'land'
    | 'jump'
    | 'click';
}
/** Authority HUD payload. Revision must change when reused arrays mutate. */
export interface MatchModel {
  phase: MatchPhase;
  round: number;
  revision: number;
  seconds: number;
  me: number;
  grounded: boolean;
  roster: readonly MatchSeat[];
  sfx: { sequence: number; events: readonly MatchCue[] };
}
/** Existing ready request: null payload, eight-byte transport limit. */
export type ReadyRequest = null;
/** Existing loaded acknowledgement; authority validates this round token. */
export interface LoadedRequest {
  round: number;
}
/** Existing targeted client movement freeze. */
export interface FreezeMessage {
  frozen: boolean;
}
