// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';
import { createPlayerLookForm } from '../src/playerLook';

it.each(['click', 'Enter'])('uses a valid character link without submitting a form on %s', (via) => {
  const select = vi.fn();
  const group = createPlayerLookForm(undefined, select);
  const input = group.querySelector('input')!;
  const use = group.querySelector('button')!;
  expect(input.form).toBeNull();
  expect(use.type).toBe('button');
  input.value = 'invalid';
  use.click();
  expect(input.validity.customError).toBe(true);
  expect(select).not.toHaveBeenCalled();
  input.value = 'https://app.gameable.com/avataros_main/tove';
  input.dispatchEvent(new Event('input'));
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true }));
  expect(select).not.toHaveBeenCalled();
  if (via === 'click') use.click();
  else input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  expect(input.validity.valid).toBe(true);
  expect(select).toHaveBeenCalledOnce();
  expect(select).toHaveBeenCalledWith(
    'https://app-origin.gameable.com/companion/public/avataros_main/tove/character.json?quality=auto',
  );
});
