import type { ActorClass } from '../../types';

/**
 * A class's default props, for a derived class to spread; throws when the class declares none.
 *
 * @param cls The class whose defaults are reused.
 * @returns The class's default props object.
 * @example props: { ...classProps(SlidingDoor), panels: 2 }
 */
export function classProps<P extends object>(cls: ActorClass<P>): P {
  const props = cls.spec.props;
  if (!props) throw new Error(`${cls.name} declares no default props`);
  return props;
}
