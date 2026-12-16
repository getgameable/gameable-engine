import { isPreset, PRESETS } from './presets';
import type { VfxPreset } from './presets';
import type { ParticlePool } from './pool';
import type { EffectCommand, ParticleVector, ResolveEntity } from './types';

const MAX_EMITTERS = 256;
const MAX_BIRTHS = 2048;

class Emitter {
  active = false;
  id = 0;
  order = 0;
  preset: VfxPreset = PRESETS.trail;
  entity: number | undefined;
  ox = 0;
  oy = 0;
  oz = 0;
  x = 0;
  y = 0;
  z = 0;
  dx = 0;
  dy = 1;
  dz = 0;
  scale = 1;
  intensity = 1;
  tinted = false;
  tr = 1;
  tg = 1;
  tb = 1;
  start = 0;
  end = 0;
  credit = 0;
}

/**
 * Fixed emitter slots and a private deterministic presentation RNG.
 *
 * @example
 * ```ts
 * import { ParticlePool } from 'gameable/vfx';
 * import { Emitters } from './emitters';
 * const emitters = new Emitters(new ParticlePool(64), new ParticlePool(64), 42);
 * emitters.update(0, 0);
 * console.log(emitters.count); // 0
 * ```
 */
export class Emitters {
  private readonly slots = Array.from({ length: MAX_EMITTERS }, () => new Emitter());
  private readonly burst = new Emitter();
  private readonly point: ParticleVector = { x: 0, y: 0, z: 0 };
  private readonly row = new Float32Array(24);
  // Passing fractional birth arguments boxes numbers on some JS tiers.
  private readonly birth = new Float64Array(7);
  // Keep fractional RNG samples out of function return values, which box without inlining.
  private readonly randomSamples = new Float64Array(7);
  private readonly unknown = new Set<string>();
  private warnedFull = false;
  private randomState: number;
  private now = 0;
  private order = 0;
  private pendingBirths = 0;
  private clockSet = false;
  births = 0;
  /** Every birth since the system was made. */
  total = 0;

  /**
   * Creates bounded emitters over the two blend pools.
   *
   * @param additive - Additive birth pool.
   * @param alpha - Alpha birth pool.
   * @param seed - Private presentation RNG seed.
   * @param resolveEntity - Optional caller-owned position resolver.
   */
  constructor(
    private additive: ParticlePool,
    private alpha: ParticlePool,
    seed = 0x9e3779b9,
    private readonly resolveEntity?: ResolveEntity,
  ) {
    this.randomState = seed | 0 || 0x9e3779b9;
  }

  /**
   * Rebind resized birth pools while preserving active effects and their clocks.
   *
   * @param additive New additive pool.
   * @param alpha New alpha pool.
   */
  setPools(additive: ParticlePool, alpha: ParticlePool): void {
    this.additive = additive;
    this.alpha = alpha;
  }

  /**
   * Counts active emitter slots.
   *
   * @returns The number of active emitters.
   */
  get count(): number {
    let count = 0;
    for (let i = 0; i < MAX_EMITTERS; i++) if (this.slots[i].active) count++;
    return count;
  }

  /**
   * Copies a play, move or stop command into pooled state.
   *
   * @param cmd - Reusable effect command.
   */
  handle(cmd: EffectCommand): void {
    if (cmd.action !== 'play') {
      if (cmd.effect === 0) return;
      for (let i = 0; i < MAX_EMITTERS; i++) {
        const e = this.slots[i];
        if (!e.active || e.id !== cmd.effect) continue;
        if (cmd.action === 'stop') e.active = false;
        else {
          e.ox = cmd.position.x;
          e.oy = cmd.position.y;
          e.oz = cmd.position.z;
        }
      }
      return;
    }
    if (!isPreset(cmd.preset)) {
      if (!this.unknown.has(cmd.preset)) {
        this.unknown.add(cmd.preset);
        console.warn('Unknown VFX preset:', cmd.preset);
      }
      return;
    }
    const preset = PRESETS[cmd.preset];
    // Replaying a named handle replaces its previous rate emitter, including with a burst.
    if (cmd.effect !== 0) {
      for (let i = 0; i < MAX_EMITTERS; i++) {
        if (this.slots[i].id === cmd.effect) this.slots[i].active = false;
      }
    }
    const e = this.burst;
    e.preset = preset;
    e.id = cmd.effect;
    e.entity = cmd.entity;
    e.ox = cmd.position.x;
    e.oy = cmd.position.y;
    e.oz = cmd.position.z;
    e.scale = Number.isFinite(cmd.scale) ? Math.max(0, cmd.scale) : 0;
    e.intensity = Number.isFinite(cmd.intensity) ? Math.max(0, cmd.intensity) : 0;
    e.tinted = cmd.tint !== undefined;
    e.tr = cmd.tint?.x ?? 1;
    e.tg = cmd.tint?.y ?? 1;
    e.tb = cmd.tint?.z ?? 1;
    let dx = cmd.direction.x;
    let dy = cmd.direction.y;
    let dz = cmd.direction.z;
    // Scale before squaring to retain hypot's overflow/underflow protection without
    // its variadic scratch allocation on JS tiers that do not inline the call.
    let length = Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz));
    if (length > 0 && Number.isFinite(length)) {
      const sx = dx / length;
      const sy = dy / length;
      const sz = dz / length;
      length *= Math.sqrt(sx * sx + sy * sy + sz * sz);
    }
    if (length < 1e-8 || !Number.isFinite(length)) {
      dx = preset.up[0];
      dy = preset.up[1];
      dz = preset.up[2];
      // Preset up vectors have bounded components.
      length = Math.sqrt(dx * dx + dy * dy + dz * dz);
    }
    e.dx = dx / length;
    e.dy = dy / length;
    e.dz = dz / length;
    if (!this.anchor(e)) return;
    e.x = this.point.x;
    e.y = this.point.y;
    e.z = this.point.z;
    const count = Math.min(MAX_BIRTHS - this.pendingBirths, Math.round(preset.burst * e.intensity));
    const birth = this.birth;
    birth[0] = e.x;
    birth[1] = e.y;
    birth[2] = e.z;
    birth[3] = this.now;
    birth[4] = 0;
    birth[5] = 0;
    birth[6] = 0;
    for (let i = 0; i < count; i++) this.spawn(e);
    if (preset.rate <= 0 || e.intensity <= 0) return;
    let target: Emitter | undefined;
    let oldest: Emitter | undefined;
    for (let i = 0; i < MAX_EMITTERS; i++) {
      const candidate = this.slots[i];
      if (!candidate.active) {
        target = candidate;
        break;
      }
      if (candidate.end === Infinity && (!oldest || candidate.order < oldest.order))
        oldest = candidate;
    }
    if (!target) {
      if (!this.warnedFull) {
        console.warn(
          'VFX emitter capacity reached; replacing the oldest looping emitter when available.',
        );
        this.warnedFull = true;
      }
      target = oldest;
    }
    if (!target) return;
    target.active = true;
    target.id = e.id;
    target.order = this.order++;
    target.preset = e.preset;
    target.entity = e.entity;
    target.ox = e.ox;
    target.oy = e.oy;
    target.oz = e.oz;
    target.x = e.x;
    target.y = e.y;
    target.z = e.z;
    target.dx = e.dx;
    target.dy = e.dy;
    target.dz = e.dz;
    target.scale = e.scale;
    target.intensity = e.intensity;
    target.tinted = e.tinted;
    target.tr = e.tr;
    target.tg = e.tg;
    target.tb = e.tb;
    target.start = this.now;
    target.end = this.now + (cmd.effect === 0 ? Math.min(preset.duration, 1) : preset.duration);
    target.credit = 0;
  }

  /**
   * Emits births spread across the elapsed frame.
   *
   * @param now - Host time in seconds.
   * @param dt - Elapsed frame time in seconds.
   */
  update(now: number, dt: number): void {
    dt = Math.max(0, dt);
    if (!this.clockSet) {
      // Commands can precede the first host-clock sample. Rebase that initial batch once.
      const shift = Math.max(0, now - dt);
      this.rebase(this.additive, shift);
      this.rebase(this.alpha, shift);
      for (let i = 0; i < MAX_EMITTERS; i++) {
        this.slots[i].start += shift;
        this.slots[i].end += shift;
      }
      this.clockSet = true;
    }
    this.now = now;
    const frameStart = now - dt;
    for (let i = 0; i < MAX_EMITTERS; i++) {
      const e = this.slots[i];
      if (!e.active) continue;
      if (!this.anchor(e)) {
        e.active = false;
        continue;
      }
      const x = this.point.x;
      const y = this.point.y;
      const z = this.point.z;
      const from = Math.max(frameStart, e.start);
      const to = Math.min(now, e.end);
      const rate = Math.min(1e9, e.preset.rate * e.intensity);
      const total = e.credit + rate * Math.max(0, to - from);
      const due = Math.floor(total + 1e-9);
      const count = Math.min(due, MAX_BIRTHS - this.pendingBirths);
      const vx = dt > 0 ? (x - e.x) / dt : 0;
      const vy = dt > 0 ? (y - e.y) / dt : 0;
      const vz = dt > 0 ? (z - e.z) / dt : 0;
      for (let n = 0; n < count; n++) {
        const birth = Math.min(to, from + (n + 1 - e.credit) / rate);
        const f = dt > 0 ? Math.min(1, Math.max(0, (birth - frameStart) / dt)) : 1;
        const sample = this.birth;
        sample[0] = e.x + (x - e.x) * f;
        sample[1] = e.y + (y - e.y) * f;
        sample[2] = e.z + (z - e.z) * f;
        sample[3] = birth;
        sample[4] = vx;
        sample[5] = vy;
        sample[6] = vz;
        this.spawn(e);
      }
      // Excess births are dropped, never deferred into an unbounded catch-up loop.
      e.credit = Math.max(0, total - due);
      e.x = x;
      e.y = y;
      e.z = z;
      if (now >= e.end) e.active = false;
    }
    this.births = this.pendingBirths;
    this.total += this.pendingBirths;
    this.pendingBirths = 0;
  }

  /**
   * Rebases commands received before the first clock sample.
   *
   * @param pool - Pool to rebase.
   * @param shift - Clock offset in seconds.
   */
  private rebase(pool: ParticlePool, shift: number): void {
    for (let i = 0; i < pool.capacity * 4; i += 4) {
      if (pool.data[1][i + 3] > 0) pool.data[0][i + 3] += shift;
    }
  }

  /**
   * Resolves an emitter into shared position storage.
   *
   * @param e - Emitter whose anchor is needed.
   * @returns Whether the followed entity exists.
   */
  private anchor(e: Emitter): boolean {
    const p = this.point;
    p.x = 0;
    p.y = 0;
    p.z = 0;
    if (e.entity !== undefined && (!this.resolveEntity || !this.resolveEntity(e.entity, p)))
      return false;
    p.x += e.ox;
    p.y += e.oy;
    p.z += e.oz;
    return true;
  }

  /**
   * Writes seven consecutive xorshift samples in [0, 1) into reusable storage.
   */
  private random(): void {
    let x = this.randomState;
    const samples = this.randomSamples;
    for (let i = 0; i < samples.length; i++) {
      x ^= x << 13;
      x ^= x >>> 17;
      x ^= x << 5;
      samples[i] = (x >>> 0) / 4294967296;
    }
    this.randomState = x;
  }

  /**
   * Fills the shared birth row and copies it into a blend pool.
   *
   * @param e - Source emitter.
   */
  private spawn(e: Emitter): void {
    const sample = this.birth;
    const p = e.preset;
    const row = this.row;
    this.random();
    const random = this.randomSamples;
    // Uniform solid-angle cone, using a stable orthogonal basis around the direction.
    const cos = 1 - random[0] * (1 - Math.cos(p.spread));
    const sin = Math.sqrt(Math.max(0, 1 - cos * cos));
    const angle = random[1] * Math.PI * 2;
    let ux: number;
    let uy: number;
    let uz: number;
    if (Math.abs(e.dy) < 0.99) {
      ux = -e.dz;
      uy = 0;
      uz = e.dx;
    } else {
      ux = e.dy;
      uy = -e.dx;
      uz = 0;
    }
    // Components are bounded by one; avoid Math.hypot's variadic scratch allocation.
    const inv = 1 / Math.sqrt(ux * ux + uy * uy + uz * uz);
    ux *= inv;
    uy *= inv;
    uz *= inv;
    const tx = e.dy * uz - e.dz * uy;
    const ty = e.dz * ux - e.dx * uz;
    const tz = e.dx * uy - e.dy * ux;
    const a = sin * Math.cos(angle);
    const b = sin * Math.sin(angle);
    const speed = (p.speed[0] + random[2] * (p.speed[1] - p.speed[0])) * e.scale;
    row[0] = sample[0];
    row[1] = sample[1];
    row[2] = sample[2];
    row[3] = sample[3];
    row[4] = (e.dx * cos + ux * a + tx * b) * speed + sample[4] * p.inherit;
    row[5] = (e.dy * cos + uy * a + ty * b) * speed + sample[5] * p.inherit;
    row[6] = (e.dz * cos + uz * a + tz * b) * speed + sample[6] * p.inherit;
    row[7] = p.life[0] + random[3] * (p.life[1] - p.life[0]);
    const start = p.colourStart;
    const end = p.colourEnd;
    const ls = start[0] * 0.2126 + start[1] * 0.7152 + start[2] * 0.0722;
    const le = end[0] * 0.2126 + end[1] * 0.7152 + end[2] * 0.0722;
    row[8] = (e.tinted ? ls * e.tr : start[0]) * e.intensity;
    row[9] = (e.tinted ? ls * e.tg : start[1]) * e.intensity;
    row[10] = (e.tinted ? ls * e.tb : start[2]) * e.intensity;
    row[11] = p.alpha[0];
    row[12] = (e.tinted ? le * e.tr : end[0]) * e.intensity;
    row[13] = (e.tinted ? le * e.tg : end[1]) * e.intensity;
    row[14] = (e.tinted ? le * e.tb : end[2]) * e.intensity;
    row[15] = p.alpha[1];
    row[16] = p.size[0] * e.scale;
    row[17] = p.size[1] * e.scale;
    row[18] = p.gravity;
    row[19] = p.drag;
    row[20] = random[4] * Math.PI * 2;
    row[21] = p.spin[0] + random[5] * (p.spin[1] - p.spin[0]);
    row[22] = random[6];
    row[23] = 0;
    (p.pool === 'additive' ? this.additive : this.alpha).spawn(row);
    this.pendingBirths++;
  }
}
