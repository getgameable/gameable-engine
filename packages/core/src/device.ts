/**
 * Which device a page runs on, read from the browser's own words. One rule for the whole engine: the
 * headset and room part asks it to offer the right buttons, and a character's loader asks it before it
 * takes a package a phone cannot hold.
 */

/** A headset (the Quest browser, Pico, Apple's headset), a phone or tablet (Android, iPhone, iPad), or a computer. */
export type DeviceKind = 'headset' | 'phone' | 'computer';

/** What `deviceHere` reads: the browser's `navigator`, or anything shaped like it. */
export interface NavigatorLike {
  readonly userAgent?: string;
  readonly maxTouchPoints?: number;
}

/**
 * Which kind of device a browser string names: a headset (the Quest browser, Pico, Apple's headset), a phone or
 * tablet (Android, iPhone, iPad), or a computer.
 *
 * @param userAgent The browser's `navigator.userAgent`.
 * @param maxTouchPoints `navigator.maxTouchPoints`, which tells an iPad apart from a Mac.
 * @returns The device kind.
 * @example
 * ```ts
 * import { deviceKind } from 'gameable/core';
 *
 * console.log(deviceKind('Mozilla/5.0 (X11; Linux x86_64; Quest 3) ... OculusBrowser/35.0')); // 'headset'
 * ```
 */
export function deviceKind(userAgent: string, maxTouchPoints = 0): DeviceKind {
  const ua = userAgent;
  if (/OculusBrowser|Quest|Pico|VisionOS|Vision Pro|WolvicBrowser|Wolvic/i.test(ua))
    return 'headset';
  if (/Android|iPhone|iPad|iPod|Mobile/i.test(ua)) return 'phone';
  // An iPad in desktop mode says Macintosh but has a touch screen.
  if (/Macintosh/.test(ua) && maxTouchPoints > 1) return 'phone';
  return 'computer';
}

/**
 * The device this page runs on, read from the browser (`navigator`). Where there is no browser (a test in
 * node, a server) it is a computer.
 *
 * @param nav The navigator to read; the page's own by default.
 * @returns The device kind.
 * @example
 * ```ts
 * import { deviceHere } from 'gameable/core';
 *
 * if (deviceHere() === 'phone') console.log('a phone: load the 256 level');
 * ```
 */
export function deviceHere(
  nav: NavigatorLike | undefined = (globalThis as { navigator?: NavigatorLike }).navigator,
): DeviceKind {
  return deviceKind(nav?.userAgent ?? '', nav?.maxTouchPoints ?? 0);
}
