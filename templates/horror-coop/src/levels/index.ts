/** Register game hooks before validating placements. */
import { validateLevel } from 'gameable';
import '../actors';
import '../mode';
import '../cargo';
import mainDocument from '../level.json';
import cast from '../cast.json';
import { mission, threats } from '../content';
const edge = mission.get('archive')!;
const threat = threats.get('listener')!;
for (const entry of mainDocument.actors) {
  if (entry.name === edge.door && entry.props) entry.props.opensWhen = [edge.switch];
  if (entry.name === 'monsterAI' && entry.props) entry.props.moveSpeed = threat.speed;
}
for (const entry of mainDocument.actors) {
  if (entry.class === 'Salvager' && entry.props) entry.props.character = cast.teammate;
  if (entry.class === 'Listener' && entry.props) entry.props.character = cast.monster;
}
export const levels = { main: validateLevel(mainDocument) };
