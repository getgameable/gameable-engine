import { defineGame } from 'gameable';
import settings from '../settings.json';

// This is the entire guest. Add prefabs, init and systems here; the player owns
// rendering, input, physics and lifecycle. Keep tuning in settings.json.
const title = { text: { title: settings.name } };

export default defineGame({
  features: settings.features,
  world: settings.world,
  update(ctx) {
    ctx.hud.set(title);
  },
});
