// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';

import { HomeMenu } from './homeMenu.js';
import { PanelSelect } from './panelSelect.js';

/** A title screen with a stack and a Ride button, as a game's markup has them. */
function homeMarkup(): { screen: HTMLElement; stack: HTMLElement; ride: HTMLButtonElement } {
  document.body.innerHTML =
    '<section id="s-title"><div id="home-stack"><button id="b-ride" type="button">Ride</button></div></section>';
  return {
    screen: document.getElementById('s-title') as HTMLElement,
    stack: document.getElementById('home-stack') as HTMLElement,
    ride: document.getElementById('b-ride') as HTMLButtonElement,
  };
}

const PAIRS = [
  {
    id: 'players',
    choices: [
      { id: 'single', label: 'Single player' },
      { id: 'multi', label: 'Multiplayer' },
    ],
  },
  {
    id: 'mode',
    choices: [
      { id: 'race', label: 'Race' },
      { id: 'brawl', label: 'Brawl' },
    ],
  },
];

describe('HomeMenu', () => {
  it('takes the pairs one by one, lights Ride when every pair is taken, and rides with the choice', () => {
    const elements = homeMarkup();
    const step = vi.fn();
    const ride = vi.fn();
    const menu = new HomeMenu(PAIRS, { step, ride }, elements);
    menu.open();
    expect(elements.stack.querySelectorAll('.pair')).toHaveLength(2);
    expect(menu.state()).toMatchObject({ taken: 0, focus: ['single', 'race'], lit: false });
    expect(elements.ride.disabled).toBe(true);
    menu.move(1);
    expect(menu.state().focus).toEqual(['multi', 'race']);
    menu.accept();
    expect(step).toHaveBeenCalledTimes(1);
    expect(menu.state().taken).toBe(1);
    expect(elements.stack.querySelectorAll('.pair')[1].classList.contains('live')).toBe(true);
    menu.move(1);
    menu.accept();
    expect(menu.state()).toMatchObject({ taken: 2, lit: true });
    expect(elements.ride.classList.contains('lit')).toBe(true);
    menu.accept();
    expect(ride).toHaveBeenCalledWith({ players: 'multi', mode: 'brawl' });
    // Back wakes the pair before.
    menu.back();
    expect(menu.state()).toMatchObject({ taken: 1, lit: false });
  });

  it('takes a tapped word with every pair before it, and keeps the choices on this device', () => {
    const elements = homeMarkup();
    const ride = vi.fn();
    const menu = new HomeMenu(
      PAIRS,
      { step: () => undefined, ride },
      { ...elements, storage: 'test.home.' },
    );
    menu.open();
    const words = elements.stack.querySelectorAll<HTMLButtonElement>('.pair:nth-child(2) .word');
    words[1].click();
    expect(menu.state()).toMatchObject({ taken: 2, focus: ['single', 'brawl'], lit: true });
    expect(localStorage.getItem('test.home.mode')).toBe('brawl');
    // Opened again, the focus is as kept.
    const again = new HomeMenu(
      PAIRS,
      { step: () => undefined, ride },
      { ...homeMarkup(), storage: 'test.home.' },
    );
    again.open();
    expect(again.state().focus).toEqual(['single', 'brawl']);
  });
});

describe('PanelSelect', () => {
  it('opens on a rider, moves the pick with wrap, tells the focus, rides and goes back', () => {
    document.body.innerHTML =
      '<section id="s-pick" class="hidden"><div id="panels"></div><button id="pick-ride"></button><button id="pick-back"></button></section>';
    const screen = document.getElementById('s-pick') as HTMLElement;
    const focus = vi.fn();
    const ride = vi.fn();
    const back = vi.fn();
    const riders = [
      { id: 'aria', name: 'Aria', machine: 'Pink Menace', colour: '#f4a', picture: '/aria.jpg' },
      {
        id: 'gunnar',
        name: 'Gunnar',
        machine: 'Juggernaut',
        colour: '#aa4',
        picture: '/gunnar.jpg',
      },
      { id: 'kaelia', name: 'Kaelia', machine: 'Hex', colour: '#4af', picture: '/kaelia.jpg' },
    ];
    const select = new PanelSelect(
      riders,
      { focus, ride, back },
      {
        screen,
        row: document.getElementById('panels') as HTMLElement,
        ride: document.getElementById('pick-ride') as HTMLElement,
        back: document.getElementById('pick-back') as HTMLElement,
      },
    );
    const panels = screen.querySelectorAll<HTMLElement>('.panel');
    expect(panels).toHaveLength(3);
    expect(panels[1].querySelector('.p-name')?.textContent).toBe('Gunnar');
    expect(select.isOpen).toBe(false);
    select.open('gunnar');
    expect(select.isOpen).toBe(true);
    expect(screen.classList.contains('hidden')).toBe(false);
    expect(select.rider).toBe('gunnar');
    expect(focus).toHaveBeenLastCalledWith('gunnar');
    expect(panels[1].classList.contains('on')).toBe(true);
    select.pick(3);
    expect(select.rider).toBe('aria');
    panels[2].click();
    expect(select.rider).toBe('kaelia');
    expect(screen.style.getPropertyValue('--c')).toBe('#4af');
    select.ride();
    expect(ride).toHaveBeenCalledWith('kaelia');
    select.back();
    expect(back).toHaveBeenCalledTimes(1);
    select.close();
    expect(screen.classList.contains('hidden')).toBe(true);
    select.ride();
    expect(ride).toHaveBeenCalledTimes(1);
  });
});
