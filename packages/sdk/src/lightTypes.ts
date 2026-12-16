/** Guest spotlight settings. Local forward is -Z; camera attachment uses the active view. @example const light: SpotLightCmd = { entity: 1, color: { x: 1, y: 1, z: 1 }, intensity: 20, radius: 12, angle: 30, penumbra: 0.4, cameraAttached: true, enabled: true }; */
export interface SpotLightCmd {
  entity: number;
  color: { x: number; y: number; z: number };
  intensity: number;
  radius: number;
  angle: number;
  penumbra: number;
  cameraAttached: boolean;
  enabled: boolean;
}
