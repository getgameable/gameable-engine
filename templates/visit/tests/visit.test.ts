/** The input contract: what the exporter's parameters and the publish lookup's JSON become. */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

import { levelPlan, levelsAtEntry, refreshLevels } from '../src/levels';
import { firstPackage, levelNaming } from '../src/startPackage';
import { readCamera } from '../src/camera';
import { applyBadge, loadPlan, placeTransform, readVisit, wantsLite } from '../src/visit';
import { panoramaYaw, placeLoad, roomViewInputs } from '../src/placeLoad';

const PAGE = 'https://cc.example/play/visit/';

/** A lookup as the studio writes it, with the levels it names. */
const LOOKUP = 'https://cc.example/companion/public/acme/nova';
const L512 = '/companion/public/acme/nova/files/l512-1790000001/character.json';
const L256 = '/companion/public/acme/nova/files/l256-1790000090/character.json';
const L128 = '/companion/public/acme/nova/files/l128-1790000095/character.json';
const FULL = '/companion/public/acme/nova/files/1790000000/character.json';
const abs = (path: string): string => `https://cc.example${path}`;
const lookupDoc = (levels: Record<string, string> | undefined) => ({
  name: 'Nova',
  id: 'nova',
  character: FULL,
  level: L512,
  ...(levels === undefined ? {} : { levels }),
});

/** A fetch stand-in answering one JSON document, counting its calls and keeping their options. */
function fakeFetch(doc: unknown, ok = true): typeof fetch & { calls: RequestInit[] } {
  const calls: RequestInit[] = [];
  const f = ((_input: RequestInfo | URL, init?: RequestInit) => {
    calls.push(init ?? {});
    return Promise.resolve({ ok, json: () => Promise.resolve(doc) } as Response);
  }) as typeof fetch & { calls: RequestInit[] };
  f.calls = calls;
  return f;
}

describe('the lookup’s levels (the lighter copies, by name)', () => {
  it('reads an empty map as none: the page keeps `level` as the one lighter copy', () => {
    const c = readVisit(`${PAGE}?visit=${encodeURIComponent(LOOKUP)}`, '/', lookupDoc({}));
    expect(c.levels).toEqual({});
    expect(c.level).toBe(abs(L512));
    expect(c.lookup).toBe(LOOKUP);
    // an older companion: no `levels` at all reads the same
    expect(readVisit(PAGE, '/', lookupDoc(undefined)).levels).toEqual({});
  });

  it('reads "512" alone (a page opened before the lighter levels were made), the same address as `level`', () => {
    const c = readVisit(PAGE, '/', lookupDoc({ '512': L512 }));
    expect(c.levels).toEqual({ '512': abs(L512) });
    expect(c.levels['512']).toBe(c.level);
  });

  it('reads all three by name, same-origin only, and never builds one address from another', () => {
    const c = readVisit(
      PAGE,
      '/',
      lookupDoc({
        '512': L512,
        '256': L256,
        '128': L128,
        bad: '/x.json',
        '64': 'https://evil.example/c.json',
      }),
    );
    expect(c.levels).toEqual({ '512': abs(L512), '256': abs(L256), '128': abs(L128) });
    expect(c.lookup).toBeNull();
  });

  it('plans by device: a computer as today, a phone the 256, a headset the lightest then up to 256', () => {
    const all = {
      character: abs(FULL),
      level: abs(L512),
      levels: { '512': abs(L512), '256': abs(L256), '128': abs(L128) },
    };
    expect(levelPlan('computer', all)).toMatchObject({ start: null, stepUp: null, single: false });
    expect(levelPlan('phone', all)).toMatchObject({
      start: abs(L256),
      startName: '256',
      stepUp: null,
    });
    expect(levelPlan('headset', all)).toMatchObject({
      start: abs(L128),
      startName: '128',
      stepUp: abs(L256),
    });
    expect(levelPlan('headset', all).names).toEqual(['128', '256', '512']);
    // 256 alone beside the 512: a headset starts there and steps nowhere (never above 256 by itself)
    const two = { ...all, levels: { '512': abs(L512), '256': abs(L256) } };
    expect(levelPlan('headset', two)).toMatchObject({
      start: abs(L256),
      startName: '256',
      stepUp: null,
    });
  });

  it('with "512" alone or no levels, a phone and a headset take the one package they have, marked single', () => {
    const one = { character: abs(FULL), level: abs(L512), levels: { '512': abs(L512) } };
    expect(levelPlan('phone', one)).toMatchObject({
      start: abs(L512),
      startName: 'package',
      single: true,
    });
    expect(levelPlan('headset', one)).toMatchObject({
      start: abs(L512),
      startName: 'package',
      stepUp: null,
      single: true,
    });
    const none = { character: abs(FULL), level: null, levels: {} };
    expect(levelPlan('phone', none)).toMatchObject({ start: abs(FULL), single: true });
    expect(levelPlan('headset', none)).toMatchObject({ start: abs(FULL), single: true });
  });

  it('the package whose files are asked early is the one the page stands on: a headset’s own start, a phone’s in its room, a computer’s as today', () => {
    const all = {
      sizes: { character: null, level: null },
      character: abs(FULL),
      level: abs(L512),
      levels: { '512': abs(L512), '256': abs(L256), '128': abs(L128) } as Record<string, string>,
    };
    const on = (lighter: boolean, device: 'computer' | 'phone' | 'headset') => ({
      lighter,
      device,
    });
    // the ordinary page, and a computer whatever was pressed: the level it draws first
    expect(firstPackage(all, on(false, 'computer'), false)).toBe(abs(L512));
    expect(firstPackage(all, on(false, 'phone'), false)).toBe(abs(L512));
    expect(firstPackage(all, on(true, 'computer'), false)).toBe(abs(L512));
    // the lighter path: what the headset part stands it on (`levelPlan`), whatever the lookup names
    const named: Record<string, string>[] = [
      all.levels,
      { '512': abs(L512), '256': abs(L256) },
      { '512': abs(L512) },
    ];
    for (const levels of named)
      for (const device of ['phone', 'headset'] as const)
        expect(firstPackage({ ...all, levels }, on(true, device), false)).toBe(
          levelPlan(device, { ...all, levels }).start,
        );
    expect(firstPackage(all, on(true, 'headset'), false)).toBe(abs(L128));
    expect(firstPackage(all, on(true, 'phone'), false)).toBe(abs(L256));
    // no levels named: the one package there is; a package whose name says others lie beside it is the headset part's to
    // look for, and nothing is asked early
    const bare = { character: abs(FULL), level: null, levels: {}, sizes: all.sizes };
    expect(firstPackage(bare, on(true, 'headset'), false)).toBe(abs(FULL));
    const kit = { ...bare, character: abs('/characters/nova_ogs512/character.json') };
    expect(levelNaming(kit.character)).toMatchObject({ own: '512' });
    expect(firstPackage(kit, on(true, 'headset'), false)).toBeNull();
    expect(firstPackage(kit, on(false, 'computer'), false)).toBe(kit.character);
    expect(levelNaming(abs('/characters/nova_phone/character.json'))).toMatchObject({
      stem: abs('/characters/nova_ogs'),
      own: '512',
    });
  });

  it('prefetches the level-only package only when the ordinary draw plan selects it', () => {
    const boot = { lighter: false, device: 'computer' } as const;
    for (const lite of [false, true]) {
      const config = readVisit(
        `${PAGE}?level=/only-level/character.json&lite=${lite ? 1 : 0}`,
        '/',
      );
      const drawn = lite ? abs('/only-level/character.json') : null;
      expect(loadPlan(config, lite).first).toBe(drawn);
      expect(firstPackage(config, boot, lite)).toBe(drawn);
    }
  });

  it('reads the lookup again at entry, fresh, and the levels it names then win over the page’s', async () => {
    const page = readVisit(
      `${PAGE}?visit=${encodeURIComponent(LOOKUP)}`,
      '/',
      lookupDoc({ '512': L512 }),
    );
    expect(levelPlan('headset', page)).toMatchObject({ start: abs(L512), single: true });
    const later = fakeFetch(lookupDoc({ '512': L512, '256': L256, '128': L128 }));
    const entry = await levelsAtEntry('headset', page, { fetcher: later, href: PAGE, base: '/' });
    expect(later.calls).toHaveLength(1);
    expect(later.calls[0]).toMatchObject({ cache: 'no-store' });
    expect(entry.refreshed).toBe(true);
    expect(entry.plan).toMatchObject({ start: abs(L128), stepUp: abs(L256), single: false });
    expect(entry.levels['256']).toBe(abs(L256));
  });

  it('a lookup that does not answer at entry leaves the page’s levels; a page without one asks nothing', async () => {
    const page = readVisit(
      `${PAGE}?visit=${encodeURIComponent(LOOKUP)}`,
      '/',
      lookupDoc({ '512': L512, '256': L256 }),
    );
    const down = fakeFetch(null, false);
    const entry = await levelsAtEntry('phone', page, { fetcher: down, href: PAGE, base: '/' });
    expect(entry.refreshed).toBe(false);
    expect(entry.plan).toMatchObject({ start: abs(L256), startName: '256' });
    const none = fakeFetch(lookupDoc({}));
    expect(await refreshLevels(null, none)).toBeNull();
    expect(none.calls).toHaveLength(0);
  });
});

describe('readVisit', () => {
  it('takes the hello world parameters the published page already sends', () => {
    const c = readVisit(
      `${PAGE}?character=/companion/public/acme/nova/files/v3/character.json&talk=/companion/public/acme/nova/&id=Nova_2&name=Nova`,
    );
    expect(c.character).toBe(
      'https://cc.example/companion/public/acme/nova/files/v3/character.json',
    );
    expect(c.talk).toBe('https://cc.example/companion/public/acme/nova/');
    expect(c.id).toBe('Nova_2');
    expect(c.name).toBe('Nova');
    expect(c.setting).toBeNull();
    expect(c.mode).toBe('chat');
    expect(c.view).toBe('half');
  });

  it('refuses addresses on another site, and falls back to the sample and the local relay', () => {
    const c = readVisit(
      `${PAGE}?character=https://evil.example/c.json&talk=//evil.example/&id=../x`,
    );
    expect(c.character).toBeNull();
    expect(c.talk).toBe('https://cc.example/services/visit/');
    expect(c.id).toBe('greeter');
    expect(c.name).toBe('Your character');
  });

  it('accepts the studio own names for modes and views', () => {
    expect(readVisit(`${PAGE}?mode=companion&view=tight`)).toMatchObject({
      mode: 'chat',
      view: 'portrait',
    });
    expect(readVisit(`${PAGE}?mode=hangout&view=wide`)).toMatchObject({
      mode: 'hangout',
      view: 'body',
    });
    expect(readVisit(`${PAGE}?mode=show&view=medium`)).toMatchObject({
      mode: 'show',
      view: 'half',
    });
    expect(readVisit(`${PAGE}?mode=anything&view=room`)).toMatchObject({
      mode: 'chat',
      view: 'room',
    });
  });

  it('reads a place from parameters, with the studio base and placement', () => {
    const c = readVisit(
      `${PAGE}?place=/env/p/world.spz&collider=/env/p/collider.glb&pano=/env/p/pano.png&placeBase=0.7466,-0.6713,1&placeAt=1,0.1,90,0.5,-1`,
    );
    expect(c.setting).toMatchObject({
      splat: 'https://cc.example/env/p/world.spz',
      collider: 'https://cc.example/env/p/collider.glb',
      pano: 'https://cc.example/env/p/pano.png',
      lite: null,
      colorSpace: 'srgb',
      base: { scale: 0.7466, floor: -0.6713, flip: true },
      placement: { scale: 1, height: 0.1, turn: 90, x: 0.5, z: -1 },
    });
  });

  it('reads the publish lookup JSON, and a parameter wins over the same field', () => {
    const doc = {
      name: 'Nova',
      id: 'nova',
      character: '/c/nova/character.json',
      level: '/c/nova/level/character.json',
      talk: '/companion/public/acme/nova/',
      greeting: '  Hey!\n  Welcome in.  ',
      mode: 'show',
      view: 'portrait',
      setting: {
        splat: '/env/p/world.spz',
        lite: '/env/p/world_500k.spz',
        base: { scale: 0.5, floor: -1, flip: false },
        placement: { scale: 20, turn: 45 },
      },
    };
    const c = readVisit(`${PAGE}?mode=hangout`, '/', doc);
    expect(c).toMatchObject({
      name: 'Nova',
      id: 'nova',
      level: 'https://cc.example/c/nova/level/character.json',
      greeting: 'Hey! Welcome in.',
      mode: 'hangout',
      view: 'portrait',
    });
    expect(c.setting?.lite).toBe('https://cc.example/env/p/world_500k.spz');
    expect(c.setting?.base).toEqual({ scale: 0.5, floor: -1, flip: false });
    // Placement is held to the studio's limits.
    expect(c.setting?.placement).toEqual({ scale: 10, height: 0, turn: 45, x: 0, z: 0 });
    // No Life setting in this lookup: the package's own, else the engine's defaults.
    expect(c.life).toBeNull();
  });

  it("carries the lookup's Life setting whole (the studio's words; the engine reads them), an object only", () => {
    const life = {
      v: 3,
      on: true,
      level: 'lively',
      variation: 80,
      follow: { head: { on: false } },
    };
    expect(readVisit(PAGE, '/', { life }).life).toEqual(life);
    expect(readVisit(PAGE, '/', { life: 'lively' }).life).toBeNull();
    expect(readVisit(PAGE, '/', { life: ['lively'] }).life).toBeNull();
  });

  it('takes a made world instead of a place, on the page\u2019s own site only', () => {
    expect(readVisit(PAGE).world).toBeNull();
    expect(readVisit(`${PAGE}?world=/worlds/forgotten-attic/world.json`).world).toBe(
      'https://cc.example/worlds/forgotten-attic/world.json',
    );
    expect(readVisit(PAGE, '/', { world: '/worlds/prairie/' }).world).toBe(
      'https://cc.example/worlds/prairie/',
    );
    expect(readVisit(`${PAGE}?world=https://elsewhere.example/w/world.json`).world).toBeNull();
  });

  it('takes a bundled folder name for the character, as the hello world does', () => {
    expect(readVisit(`${PAGE}?character=nova_cc`, '/play/visit/').character).toBe(
      'https://cc.example/play/visit/characters/nova_cc/character.json',
    );
  });
});

describe('placeTransform', () => {
  it('stands a turned-over place with its floor on the character floor, as the studio does', () => {
    const t = placeTransform({
      base: { scale: 0.7466, floor: -0.6713, flip: true },
      placement: { scale: 1, height: 0, turn: 0, x: 0, z: 0 },
    });
    expect(t.position[1]).toBeCloseTo(0.6713, 6);
    expect(t.scale).toBeCloseTo(0.7466, 6);
    expect(t.quaternion).toEqual([1, 0, -0, 0]);
  });

  it('turns about the vertical and scales with the owner placement', () => {
    const t = placeTransform({
      base: { scale: 2, floor: -1, flip: false },
      placement: { scale: 0.5, height: 0.2, turn: 180, x: 1, z: -2 },
    });
    expect(t.position).toEqual([1, 0.7, -2]);
    expect(t.scale).toBe(1);
    expect(t.quaternion[1]).toBeCloseTo(1, 6);
  });
});

describe('wantsLite', () => {
  it('gives a phone the lighter load and lets ?lite= decide', () => {
    expect(wantsLite(null, { coarse: true, shortSide: 390, memoryGb: 8 })).toBe(true);
    expect(wantsLite(null, { coarse: false, shortSide: 800, memoryGb: 4 })).toBe(true);
    expect(wantsLite(null, { coarse: false, shortSide: 800, memoryGb: 16 })).toBe(false);
    expect(wantsLite(false, { coarse: true, shortSide: 390, memoryGb: 2 })).toBe(false);
    expect(wantsLite(true, { coarse: false, shortSide: 1400, memoryGb: 32 })).toBe(true);
  });
  it('gives a browser without WebGPU the lighter load too, unless ?lite= says otherwise', () => {
    expect(wantsLite(null, { coarse: false, shortSide: 1400, memoryGb: 32, webgpu: false })).toBe(
      true,
    );
    expect(wantsLite(null, { coarse: false, shortSide: 1400, memoryGb: 32, webgpu: true })).toBe(
      false,
    );
    expect(wantsLite(false, { coarse: false, shortSide: 1400, memoryGb: 32, webgpu: false })).toBe(
      false,
    );
  });
});

describe('loadPlan', () => {
  const doc = {
    character: '/companion/public/acme/nova/files/9/character.json',
    level: '/companion/public/acme/nova/files/l512-9/character.json',
    packages: { full: { bytes: 86716008 }, level: { bytes: 58508102 } },
  };
  const full = 'https://cc.example/companion/public/acme/nova/files/9/character.json';
  const light = 'https://cc.example/companion/public/acme/nova/files/l512-9/character.json';

  it('gives a phone the lighter copy alone and a computer the lighter copy first, then the full one', () => {
    const c = readVisit(PAGE, '/', doc);
    expect(c.sizes).toEqual({ character: 86716008, level: 58508102 });
    expect(loadPlan(c, true)).toEqual({ first: light, then: null, firstBytes: 58508102 });
    expect(loadPlan(c, false)).toEqual({ first: light, then: full, firstBytes: 58508102 });
  });

  it('loads the full copy alone when there is no lighter one', () => {
    const alone = readVisit(PAGE, '/', { ...doc, level: null, packages: {} });
    expect(alone.sizes).toEqual({ character: null, level: null });
    expect(loadPlan(alone, false)).toEqual({ first: full, then: null, firstBytes: null });
    expect(loadPlan(alone, true)).toEqual({ first: full, then: null, firstBytes: null });
  });
});

// The place's lighter points
// were smeared on an older MacBook Air on Safari and on phones; the phone load shows the panorama.
describe('placeLoad', () => {
  const setting = {
    splat: 'https://cc.example/p/world.spz',
    lite: 'https://cc.example/p/world_lite.ply',
    pano: 'https://cc.example/p/pano.webp',
  };

  it('a computer on the full load draws the place’s points, its panorama while they stream', () => {
    expect(placeLoad(setting, false)).toEqual({ splat: setting.splat, pano: setting.pano });
  });

  it('the phone load (a phone, small memory, no WebGPU) shows the panorama alone, never the lighter points', () => {
    expect(placeLoad(setting, true)).toEqual({ splat: null, pano: setting.pano });
  });

  it('the phone load of a place with no panorama shows no place; no place is no place', () => {
    expect(placeLoad({ ...setting, pano: null }, true)).toEqual({ splat: null, pano: null });
    expect(placeLoad(null, true)).toEqual({ splat: null, pano: null });
    expect(placeLoad(null, false)).toEqual({ splat: null, pano: null });
  });

  it('the room view (the page reloaded by the room button) asks for and draws no place and no world', () => {
    const config = { name: 'Linh', setting, world: 'https://cc.example/w/world.json' };
    expect(roomViewInputs(config, 'ar')).toEqual({ name: 'Linh', setting: null, world: null });
    // a headset's view and the ordinary page keep them (a headset's view is all around the person)
    expect(roomViewInputs(config, 'vr')).toBe(config);
    expect(roomViewInputs(config, null)).toBe(config);
    // the page takes its inputs through it before anything is asked (the place's picture is asked early)
    const src = readFileSync(new URL('../src/instance.ts', import.meta.url), 'utf8');
    expect(src).toMatch(/const config = roomViewInputs\(loadedVisit\.config, preBoot\.entering\);/);
    expect(src.indexOf('roomViewInputs(loadedVisit')).toBeLessThan(src.indexOf('loadEarly('));
  });

  it('both pages take the place through it and never load the lighter points', () => {
    const src = readFileSync(new URL('../src/instance.ts', import.meta.url), 'utf8');
    expect(src.match(/placeLoad\(config\.setting, lite\)/g)?.length).toBe(2);
    expect(src).not.toMatch(/setting\.lite/);
    expect(src).toMatch(/: panoramaStage\(engine, setting, physics\)/);
    expect(src).toMatch(/else if \(panorama\) panoramaStage\(engine, panorama, null\);/);
  });
});

describe("the page's credit, from the lookup's badge", () => {
  const lookup = (badge: unknown) => readVisit(PAGE, '/', { name: 'Nova', badge }).badge;

  it('reads its words and link, and shows it unless show is false', () => {
    expect(
      lookup({
        show: true,
        href: 'https://app.gameable.com/?ref=acme/nova',
        text: 'Made with Gameable',
      }),
    ).toEqual({
      show: true,
      href: 'https://app.gameable.com/?ref=acme/nova',
      text: 'Made with Gameable',
    });
    expect(lookup({ show: false, href: 'https://app.gameable.com/', text: 'x' })?.show).toBe(false);
    expect(lookup({ href: 'https://app.gameable.com/' })).toEqual({
      show: true,
      href: 'https://app.gameable.com/',
      text: 'Made with Gameable',
    });
  });

  it('is null without a badge or with a link that is not http(s): the page keeps its own chip', () => {
    expect(lookup(undefined)).toBeNull();
    expect(readVisit(PAGE).badge).toBeNull();
    expect(lookup({ show: true, href: 'javascript:alert(1)', text: 'x' })).toBeNull();
    expect(lookup({ show: true, text: 'x' })).toBeNull();
  });

  it('draws it on the chip: new tab and noopener; hidden when show is false; unchanged without one', () => {
    const chip = () => ({
      link: {
        href: 'https://engine.gameable.com/',
        target: '_blank',
        rel: 'noreferrer',
        hidden: false,
      },
      label: { textContent: 'Made with Gameable' as string | null },
    });
    const shown = chip();
    applyBadge(shown, {
      show: true,
      href: 'https://app.gameable.com/?ref=acme/nova',
      text: 'Made with Gameable',
    });
    expect(shown.link).toEqual({
      href: 'https://app.gameable.com/?ref=acme/nova',
      target: '_blank',
      rel: 'noopener',
      hidden: false,
    });
    expect(shown.label.textContent).toBe('Made with Gameable');
    const hidden = chip();
    applyBadge(hidden, { show: false, href: 'https://app.gameable.com/', text: 'x' });
    expect(hidden.link.hidden).toBe(true);
    const old = chip();
    applyBadge(old, null);
    expect(old).toEqual(chip());
  });
});

describe('the ordinary page is the base\u2019s whatever the browser answers (the keeper\u2019s rule)', () => {
  it('a phone with a room view loads `level` (the 512, its mouth inside), never the 256: the levels map plays no part until a press', () => {
    const c = readVisit(
      `${PAGE}?visit=${encodeURIComponent(LOOKUP)}`,
      '/',
      lookupDoc({ '512': L512, '256': L256, '128': L128 }),
    );
    // the page's own plan on a phone (the lighter load): the base's `level`, the full package behind nothing
    expect(loadPlan(c, true)).toEqual({ first: abs(L512), then: null, firstBytes: null });
    // a computer: the lighter copy first, then the full one, as before
    expect(loadPlan(c, false)).toMatchObject({ first: abs(L512), then: abs(FULL) });
  });
});

describe('the first part of the points, from the lookup (the studio stage draws its first block first)', () => {
  const SHA = 'a'.repeat(64);
  const first = (src: string, sha256 = SHA, count: unknown = 33316) => ({ src, sha256, count });
  const doc = (level: unknown, full: unknown = null) => ({
    character: FULL,
    level: L512,
    packages: {
      full: { character: FULL, ...(full === null ? {} : { first: full }) },
      level: { character: L512, ...(level === null ? {} : { first: level }) },
    },
  });

  it('names each package’s first part by the package’s own address', () => {
    const c = readVisit(PAGE, '/', doc(first(L512.replace('character.json', 'first.psp'))));
    expect(c.firstPoints).toEqual({
      [abs(L512)]: {
        src: abs(L512.replace('character.json', 'first.psp')),
        sha256: SHA,
        count: 33316,
      },
    });
    expect(c.firstPoints[c.level ?? '']).toBeDefined();
  });

  it('leaves out one on another site, without a hash, or without a count', () => {
    expect(readVisit(PAGE, '/', doc(first('https://evil.example/first.psp'))).firstPoints).toEqual(
      {},
    );
    expect(readVisit(PAGE, '/', doc(first('/x/first.psp', 'nothex'))).firstPoints).toEqual({});
    expect(readVisit(PAGE, '/', doc(first('/x/first.psp', SHA, 0))).firstPoints).toEqual({});
    expect(readVisit(PAGE, '/', doc(first('/x/first.psp', SHA, 1.5))).firstPoints).toEqual({});
  });

  it('is empty for a lookup that names none, and for the page’s own parameters', () => {
    expect(readVisit(PAGE, '/', doc(null)).firstPoints).toEqual({});
    expect(readVisit(`${PAGE}?character=${encodeURIComponent(FULL)}`).firstPoints).toEqual({});
  });
});

describe("the owner's lens, from the lookup's inputs.lens", () => {
  it('reads the two angles, and none from a lookup that names none', () => {
    expect(readVisit(PAGE, '/', { inputs: { lens: { fov: 16.07, phone: 16.07 } } }).lens).toEqual({
      fov: 16.07,
      phone: 16.07,
    });
    expect(readVisit(PAGE).lens).toBeNull();
  });
});

describe("the owner's camera, from the lookup's inputs.camera", () => {
  it('movable and limited when the lookup names none (a page published before the Publish sheet had camera choices)', () => {
    expect(readVisit(PAGE).camera).toEqual({ move: true, free: false });
    expect(readCamera({ inputs: {} })).toEqual({ move: true, free: false });
  });

  it('reads both switches; a camera kept still is never free', () => {
    expect(readCamera({ inputs: { camera: { move: true, free: true } } })).toEqual({
      move: true,
      free: true,
    });
    expect(readCamera({ inputs: { camera: { move: false, free: true } } })).toEqual({
      move: false,
      free: false,
    });
    expect(
      readVisit(PAGE, '/', { inputs: { camera: { move: true, free: true } } }).camera.free,
    ).toBe(true);
  });
});

// Alone, Tyrone's panorama showed brick houses behind him where his place's
// points show the diner: the panorama stood a quarter turn off the place.
describe('panoramaYaw', () => {
  /** where the panorama's middle column (along +x in three) looks once turned about up */
  const middle = (turn: number): [number, number] => {
    const a = panoramaYaw(turn);
    return [Math.cos(a), -Math.sin(a)];
  };

  it('stands a made place’s panorama as its points stand: its middle column along the place’s -z', () => {
    const [x, z] = middle(0);
    expect(x).toBeCloseTo(0, 9);
    expect(z).toBeCloseTo(-1, 9);
  });

  it('then turns it with the place’s own turn, as the points turn', () => {
    // the place's -z turned a quarter about up looks along -x
    const [x, z] = middle(90);
    expect(x).toBeCloseTo(-1, 9);
    expect(z).toBeCloseTo(0, 9);
    expect(panoramaYaw(-30)).toBeCloseTo((60 * Math.PI) / 180, 12);
  });

  it('the page turns the panorama by it', () => {
    const src = readFileSync(new URL('../src/panorama.ts', import.meta.url), 'utf8');
    expect(src).toMatch(/backgroundRotation\.y = panoramaYaw\(setting\.placement\.turn\);/);
  });
});
