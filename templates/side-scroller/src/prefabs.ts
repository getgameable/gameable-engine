import { CharacterPawn, characterMovement, defineActor } from 'gameable';

/** Cast the person's character using the base template's char.hero manifest id.
 * @example spawnActor(ctx, Hero, { position: { x: 0, y: 0.92, z: 0 } });
 */
export const Hero = defineActor('SideHero', {
  ...CharacterPawn.spec,
  props: {
    ...CharacterPawn.spec.props!,
    character: 'char.hero',
    maxWalkSpeed: 5,
    jumpZVelocity: 7,
  },
  components: { root: characterMovement({ planeZ: 0, airControl: 0.8 }) },
});

/** Centre height used by the inherited XR page. @example const height = HERO_CENTRE; */
export const HERO_CENTRE = 0.89;
