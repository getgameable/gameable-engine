/** Shared health operations for the player and enemies. No new i-frames. */
import { createDamage } from 'gameable';

/** Every combatant uses the same death bookkeeping; reset by resetWeapon. */
export const damage = createDamage({ capacity: 512 });
