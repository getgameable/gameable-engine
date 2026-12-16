import { defineDataTable } from 'gameable';
import arden from './arden.json';
import brook from './brook.json';
import cleo from './cleo.json';
import dev from './dev.json';
export const conversations = defineDataTable('life.conversations', {
  description: 'Neighbour dialogue by relationship stage and moment.',
  rows: { ...arden, ...brook, ...cleo, ...dev },
});
