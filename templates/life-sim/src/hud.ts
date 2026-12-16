/** Publish only on a choice/phase change; idle frames reuse retained models. */
import { countItem, getAttribute, hasTag, type GameContext, type UiNode } from 'gameable';
import cast from './cast.json';
import { requiredRow } from './requiredRow';
import { moments, replies, stage } from './content';
import { conversation } from './conversation';
import { life, resident } from './state';
import { buildSave } from './persistence';
let revision = -1;
let prompt = '';
let send: GameContext['hud']['set'] | undefined;
function capture(model: Record<string, unknown>): boolean {
  const text = model.text as { prompt?: string } | undefined;
  const next = text?.prompt ?? '';
  if (next !== prompt) {
    prompt = next;
    life().revision++;
  }
  return true;
}
export function resetHud(ctx?: GameContext): void {
  revision = -1;
  if (!ctx) return;
  // As in the base template, retain Interactable's prompt intent and compose one HUD.
  if (send) ctx.hud.set = send;
  send = ctx.hud.set.bind(ctx.hud);
  ctx.hud.set = capture;
  prompt = '';
}
export function drawLife(ctx: GameContext): void {
  const s = life(),
    actor = resident();
  if (revision === s.revision) return;
  revision = s.revision;
  const mood = getAttribute(actor, 'mood'),
    energy = getAttribute(actor, 'energy');
  const people = cast.neighbours.map(
    (who, i) => `${who.name}: ${stage(s.closeness[i])} (${s.closeness[i]})`,
  );
  const children: UiNode[] = [
    {
      type: 'text',
      text:
        s.day === 0
          ? 'Press Play to begin your week'
          : `Day ${s.day} · ${moments[s.moment]} · ${s.actions} actions`,
    },
    {
      type: 'text',
      text: `Coins: ${countItem(actor, 'coin')} · Hunger: ${getAttribute(actor, 'hunger')}`,
    },
    ...people.map((text) => ({ type: 'text' as const, text })),
    {
      type: 'text',
      size: 'sm',
      tone: 'muted',
      text: 'WASD / sticks: move · E / tap: interact · 1–3: reply · Q: sleep',
    },
  ];
  if (prompt && s.talking < 0 && !s.ended)
    children.push({ type: 'text', tone: 'accent', text: prompt });
  if (s.notice) children.push({ type: 'text', size: 'sm', text: s.notice });
  if (s.talking >= 0) {
    const row = conversation();
    children.push({
      type: 'text',
      text: `${cast.neighbours[s.talking].name}: ${row.lines[s.line]}`,
    });
    for (let i = 0; i < row.replies.length; i++)
      children.push({
        type: 'button',
        id: String(i + 1),
        text: `${i + 1}. ${requiredRow(replies, row.replies[i]).label}`,
      });
  } else if (!s.ended && s.day > 0)
    children.push({ type: 'button', id: 'sleep', text: 'Sleep until next moment' });
  if (s.ended)
    children.push(
      { type: 'text', text: s.summary },
      { type: 'button', id: 'restart', text: 'Live another week (R)' },
    );
  ctx.ui.set({
    type: 'panel',
    id: 'life',
    anchor: 'top-left',
    width: 360,
    title: 'Little moments',
    gap: 8,
    padding: 16,
    children,
  });
  send?.({
    crosshair: false,
    bars: { mood: { value: mood, max: 100 }, energy: { value: energy, max: 100 } },
    life: {
      revision,
      save: s.day > 0 ? buildSave(ctx) : null,
      day: s.day,
      moment: moments[s.moment],
      seatedAt: s.seatedAt,
      seated: hasTag(actor, 'state.seated'),
      hero: ctx.player,
      ended: s.ended,
    },
  });
}
