import { defineDataTable } from 'gameable';

/** Tactical content: mirrored for the visitors. */
export const roles = defineDataTable('StreetRoles', {
  description: 'Formation offsets and chase radii for street football.',
  rows: {
    defender: { depth: -7, width: 0, chase: 3 },
    support: { depth: -2, width: 3, chase: 5 },
    striker: { depth: 3, width: -2, chase: 20 },
  },
});
export const roleNames = ['defender', 'support', 'striker'] as const;
export const teamNames = ['', 'Lanterns', 'Comets'] as const;
export const roster = new Int32Array(6);
export const controllers = new Int32Array(6);
export const targets = Array.from({ length: 6 }, () => ({ x: 0, y: 5.15, z: 0 }));
export const match = {
  ball: 0,
  owner: -1,
  lastTeam: 1,
  controlled: 0,
  charge: 0,
  wasCharging: false,
  loose: 0,
  cooldown: new Float32Array(6),
  kickoff: 0,
  restartTeam: 1,
  banner: '',
  bannerTime: 0,
  follow: false,
  aiClock: 0,
  lastShot: 0,
  lastPass: -1,
};
export function team(index: number): number {
  return index < 3 ? 1 : 2;
}
export function direction(index: number): number {
  return index < 3 ? 1 : -1;
}
