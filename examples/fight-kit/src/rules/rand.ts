// The fight's own random numbers: a fixed sequence, started again with each match, so a fight played with the same
// inputs plays the same way (and a test of one never passes or fails by chance).
let s = 1;

export function seedRand(seed: number): void {
  s = seed >>> 0 || 1;
}

/** 0 up to 1, like Math.random */
export function rand(): number {
  s = (s * 1664525 + 1013904223) >>> 0;
  return s / 4294967296;
}
