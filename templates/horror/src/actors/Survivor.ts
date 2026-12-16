import { defineActor, scene, stamina } from 'gameable';
/** Stamina owner for the first-person prefab player. */
export const Survivor = defineActor('Survivor', {
  components: {
    root: scene(),
    stamina: stamina({ maximum: 5, drain: 1, regen: 0.5, recoveryDelay: 1 }),
  },
});
