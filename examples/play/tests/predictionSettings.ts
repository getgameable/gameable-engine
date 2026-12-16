import authored from '../../race-modular/settings.json';
import { parseSettings } from 'gameable/presentation';

const parsed = parseSettings(authored);
export const settings = { ...parsed, gameplay: parsed.gameplay! };
