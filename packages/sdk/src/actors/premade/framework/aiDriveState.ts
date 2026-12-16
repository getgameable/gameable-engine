import type { AITarget } from './aiState';
import type { DriveSettings, DriveTuning } from './drivingPolicy';

/**
 * Shared request options; speeds are metres/second and distances metres.
 *
 * @example driveTowards(ctx, ai, point, { speed: 15, tuning: { maxSpeed: 20 } });
 */
export interface DriveOptions {
  speed?: number;
  acceptanceRadius?: number;
  stopAtTarget?: boolean;
  tuning?: Partial<DriveTuning>;
}
/**
 * Racing line controls. cornerSpeed is the minimum preview corner speed in m/s.
 *
 * @example followRacingLine(ctx, ai, ['start', 'bend', 'finish'], { speed: 15, loop: true });
 */
export interface RacingLineOptions extends DriveOptions {
  lookAhead?: number;
  cornerSpeed?: number;
  lateralOffset?: number;
  loop?: boolean;
}
/**
 * Pursuit prediction in seconds/metres. A ram lasts 0.5 seconds; cooldown starts at its onset.
 *
 * @example chaseVehicle(ctx, ai, suspect, { leadTime: 0.5, ramCooldown: 4 });
 */
export interface ChaseOptions extends DriveOptions {
  leadTime?: number;
  maxLead?: number;
  ramDistance?: number;
  ramCooldown?: number;
}
interface Common {
  pawn: number;
  settings: DriveSettings;
  stuck: number;
  reverse: number;
  attempts: number;
}
/**
 * JSON-safe discriminated driving intent, including recovery and line progress.
 *
 * @example const kind: DriveRequest['kind'] = 'line';
 */
export type DriveRequest = Common &
  (
    | { kind: 'target'; target: AITarget }
    | {
        kind: 'line';
        points: number[];
        source: number;
        names: number[];
        segment: number;
        distance: number;
        loop: boolean;
        cornerSpeed: number;
        lateralOffset: number;
      }
    | {
        kind: 'chase';
        target: AITarget;
        leadTime: number;
        maxLead: number;
        ramDistance: number;
        ramCooldown: number;
        cooldown: number;
        ram: number;
      }
  );
