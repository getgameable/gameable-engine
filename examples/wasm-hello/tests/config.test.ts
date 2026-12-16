import { describe, expect, it } from 'vitest';
import { pickPackage, planPackages, readConfig } from '../src/config';

const page = 'https://cc.example/play/wasm-hello/';

describe('page configuration', () => {
  it('defaults to the bundled greeter and the hello relay', () => {
    expect(readConfig(page, '/play/wasm-hello/')).toEqual({
      character: 'https://cc.example/play/wasm-hello/characters/greeter/character.json',
      talk: 'https://cc.example/services/hello/',
      id: 'greeter',
      name: 'Gameable guide',
      greeting: '',
      setting: 'studio',
      view: 'medium',
      mode: 'chat',
    });
  });
  it('takes a published character and its relay from the query', () => {
    const config = readConfig(
      `${page}?character=/companion/public/acme/nova/files/character.json&talk=/companion/public/acme/nova&id=Nova_2&name=Nova`,
      '/play/wasm-hello/',
    );
    expect(config).toEqual({
      character: 'https://cc.example/companion/public/acme/nova/files/character.json',
      talk: 'https://cc.example/companion/public/acme/nova/',
      id: 'Nova_2',
      name: 'Nova',
      greeting: '',
      setting: 'studio',
      view: 'medium',
      mode: 'chat',
    });
  });
  it("takes the phones' copy and the publisher's choices", () => {
    const config = readConfig(
      `${page}?character=/companion/public/acme/nova/files/1/character.json&level=/companion/public/acme/nova/files/l512-1/character.json&name=Nova&greeting=Welcome%20%26%20hello!&setting=Retro&view=tight&mode=game`,
      '/play/wasm-hello/',
    );
    expect(config.level).toBe(
      'https://cc.example/companion/public/acme/nova/files/l512-1/character.json',
    );
    expect([config.greeting, config.setting, config.view, config.mode]).toEqual([
      'Welcome & hello!',
      'Retro',
      'tight',
      'game',
    ]);
    expect(pickPackage(config, true)).toEqual({ src: config.level, which: 'level' });
    expect(pickPackage(config, false)).toEqual({ src: config.character, which: 'full' });
    // a phone the lighter copy alone; a computer the lighter copy first, then the full one
    expect(planPackages(config, true)).toEqual({ src: config.level, which: 'level', then: null });
    expect(planPackages(config, false)).toEqual({
      src: config.level,
      which: 'level',
      then: config.character,
    });
    expect(planPackages(config, false, false)).toEqual({
      src: config.character,
      which: 'full',
      then: null,
    });
  });
  it('refuses a lighter copy from another site and odd choices', () => {
    const config = readConfig(
      `${page}?character=my-character&level=https://evil.example/c.json&setting=<b>&view=${'x'.repeat(65)}&mode=`,
      '/play/wasm-hello/',
    );
    expect(config.level).toBeUndefined();
    expect([config.setting, config.view, config.mode]).toEqual(['studio', 'medium', 'chat']);
    expect(pickPackage(config, true)).toEqual({ src: config.character, which: 'full' });
    expect(planPackages(config, false)).toEqual({
      src: config.character,
      which: 'full',
      then: null,
    });
  });
  it('takes a bundled export by its folder name', () => {
    const config = readConfig(`${page}?character=my-character`, '/play/wasm-hello/');
    expect(config.character).toBe(
      'https://cc.example/play/wasm-hello/characters/my-character/character.json',
    );
    expect(config.id).toBe('greeter');
  });
  it('refuses other origins and odd ids', () => {
    const config = readConfig(
      `${page}?character=https://evil.example/c.json&talk=//evil.example/&id=../x`,
      '/',
    );
    expect(config.character).toBe('https://cc.example/characters/greeter/character.json');
    expect(config.talk).toBe('https://cc.example/services/hello/');
    expect(config.id).toBe('greeter');
  });
});
