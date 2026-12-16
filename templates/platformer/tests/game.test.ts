import { describe, it, expect } from 'vitest';
import { Transform, validateLevel } from 'gameable';
import { press } from 'gameable/test';
import { boot } from './harness';
import { controller, course } from '../src/course';
import { Star } from '../src/actors/course';
import level from '../src/level.json';
import assets from '../src/assets.json';

function collect(h: ReturnType<typeof boot>) {
  for (const a of level.actors)
    if (a.class === 'Star') h.place(...(a.position as [number, number, number]));
}
describe('platformer course', () => {
  it('has a valid level', () => {
    expect(validateLevel(level).actors.length).toBeGreaterThan(10);
  });
  it('gives all static course geometry and stars a registered visible asset', () => {
    const ids = new Set(assets.assets.map((a) => a.id));
    expect(ids.has(Star.spec.props?.asset ?? '')).toBe(true);
    for (const actor of level.actors) {
      if (actor.class === 'MeshActor' || actor.class === 'Star') {
        expect(ids.has((actor.props as { asset: string }).asset)).toBe(true);
      }
    }
  });
  it('waits for Play and keeps time still before start', () => {
    const h = boot(false);
    h.step(60);
    h.tap('Space');
    expect(course.time).toBe(0);
    expect(controller.state.platforming.jumps).toBe(0);
  });
  it('boots the cast character and drives move, double jump and dash through input', () => {
    const h = boot();
    press(h.input, 'W');
    const out = h.step(10);
    expect(
      out.commands.some((c) => c.tag === 'move-character' && c.val.desiredVelocity.z < 0),
    ).toBe(true);
    h.tap('Space');
    h.body[14] = 4;
    h.tap('Space');
    expect(controller.state.platforming.jumps).toBe(2);
    h.tap('Q');
    expect(controller.state.platforming.cooldown).toBeGreaterThan(0);
  });
  it('collects each star only once and updates the HUD', () => {
    const h = boot();
    const a = h.named.get('star1')!;
    h.place(a.position.x, a.position.y, a.position.z);
    expect(course.stars).toBe(1);
    h.place(0, 12, 0);
    h.place(a.position.x, a.position.y, a.position.z);
    expect(course.stars).toBe(1);
    expect(h.hud.text.stars).toContain('1 / 4');
  });
  it('respawns at the start before a checkpoint, preserving the clock', () => {
    const h = boot();
    h.step(30);
    const time = course.time;
    h.place(0, 4, -5);
    expect(Transform.y[h.guest.state.player]).toBeCloseTo(11.4);
    expect(course.time).toBeGreaterThan(time);
  });
  it('saves the midpoint and respawns there after a fall without losing stars', () => {
    const h = boot();
    h.place(0, 12.5, -7);
    h.place(1.8, 12.4, -20);
    expect(course.checkpoint).toBe(false);
    h.place(0, 4, -20);
    expect(Transform.z[h.guest.state.player]).toBeCloseTo(0);
    h.place(0, 12.4, -20);
    expect(course.checkpoint).toBe(true);
    h.place(0, 4, -20);
    expect(Transform.z[h.guest.state.player]).toBeCloseTo(-20);
    expect(Transform.y[h.guest.state.player]).toBeCloseTo(12.4);
    expect(course.stars).toBe(2);
  });
  it('uses the premade jump pad launch', () => {
    const h = boot();
    const out = h.place(0, 11.65, -22);
    expect(out.commands.some((c) => c.tag === 'set-body-velocity' && c.val.linear?.y === 11)).toBe(
      true,
    );
  });
  it('moves the ferry and rotates the spinner', () => {
    const h = boot();
    const ferry = h.named.get('ferry')!,
      spinner = h.named.get('spinner')!;
    const z = ferry.position.z,
      qy = spinner.rotation.y;
    h.step(30);
    expect(ferry.position.z).not.toBe(z);
    expect(spinner.rotation.y).not.toBe(qy);
  });
  it('requires all stars to finish, stops the clock and records best time', () => {
    const h = boot();
    h.place(0, 15.4, -39);
    expect(course.finished).toBe(false);
    collect(h);
    h.place(0, 15.4, -39);
    expect(course.finished).toBe(true);
    const time = course.time;
    h.step(60);
    expect(course.time).toBe(time);
    expect(course.best).toBe(time);
  });
  it('retry resets progress and pickups while preserving the best time', () => {
    const h = boot();
    collect(h);
    h.place(0, 15.4, -39);
    const best = course.best;
    h.tap('R');
    expect(course.finished).toBe(false);
    expect(course.stars).toBe(0);
    expect(course.checkpoint).toBe(false);
    expect(course.best).toBe(best);
    h.place(0, 12.5, -7);
    expect(course.stars).toBe(1);
    h.place(0, 4, -10);
    expect(Transform.z[h.guest.state.player]).toBeCloseTo(0);
  });
  it('shows keyboard, gamepad, touch and dash cooldown help', () => {
    const h = boot();
    h.body[14] = 4;
    h.tap('Q');
    expect(h.hud.text.keyboard).toContain('Q');
    expect(h.hud.text.gamepad).toContain('B');
    expect(h.hud.text.touch).toContain('Dash');
    expect(h.hud.text.dash).not.toBe('ready');
  });
});
