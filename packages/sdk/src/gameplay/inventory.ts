import type { GameplayPart } from './steps';

/**
 * A fixed-slot bag for each owner. Owners are indices 0..owners-1, not entity ids.
 * Counts and amounts are nonnegative safe integers. Moves preserve totals and emit
 * no events. Transfers notify in ascending owner order; clear notifies in ascending
 * item order. Other changes notify once, synchronously, after the whole mutation.
 * Reset and restore do not notify. A transfer to oneself succeeds if the items exist.
 *
 * @example
 * ```ts
 * import { createInventory, type Inventory } from 'gameable';
 * const bag: Inventory = createInventory({ owners: 1, slots: 4, items: [{ id: 'key' }] });
 * bag.add(0, 'key');
 * ```
 */
export interface Inventory extends GameplayPart {
  /** Resolve an item id; unknown ids throw with the known ids. */
  item(id: string): number;
  /** Get an item's id. Invalid indices throw. */
  itemId(index: number): string;
  /** Fill existing stacks, then empty slots, lowest first; return overflow. */
  add(owner: number, item: string | number, amount?: number): number;
  /** Remove from highest slots first, atomically; zero always succeeds. */
  remove(owner: number, item: string | number, amount?: number): boolean;
  /** Total amount of an item. */
  count(owner: number, item: string | number): number;
  /** Whether at least amount (default 1) is held. */
  has(owner: number, item: string | number, amount?: number): boolean;
  /** Item index at a slot, or -1 when empty. */
  slotItem(owner: number, slot: number): number;
  /** Count at a slot, or zero when empty. */
  slotCount(owner: number, slot: number): number;
  /** Merge matching stacks; otherwise swap slots. Moving onto itself does nothing. */
  move(owner: number, fromSlot: number, toSlot: number): void;
  /** Empty an owner's bag. */
  clear(owner: number): void;
  /** Transfer atomically, only if the source holds and destination fits everything. */
  transfer(fromOwner: number, toOwner: number, item: string | number, amount: number): boolean;
}

/**
 * Create preallocated inventories. Item ids must be unique; stacks default to 1
 * and must be integers in 1..65535. At most 32768 items fit the Int16 slot index.
 * Invalid indices, amounts and options throw. Runtime operations allocate nothing.
 *
 * @param options Owner/slot capacities, item definitions and optional change callback.
 * @param options.owners Number of owner indices, not entity ids.
 * @param options.slots Number of slots per owner.
 * @param options.items Unique ids and maximum per-slot stack sizes.
 * @param options.onChange Synchronous notifications; see Inventory for ordering.
 * @returns Empty inventories implementing the gameplay lifecycle.
 * @example
 * ```ts
 * import { createInventory } from 'gameable';
 * const bags = createInventory({ owners: 2, slots: 3, items: [{ id: 'coin', stack: 99 }] });
 * bags.add(0, 'coin', 12);
 * bags.transfer(0, 1, 'coin', 4);
 * console.log(bags.count(1, 'coin')); // 4
 * ```
 */
export function createInventory(options: {
  owners: number;
  slots: number;
  items: readonly { id: string; stack?: number }[];
  onChange?: (owner: number, item: number, total: number) => void;
}): Inventory {
  const { owners, slots, onChange } = options;
  if (
    !Number.isSafeInteger(owners) ||
    owners < 1 ||
    !Number.isSafeInteger(slots) ||
    slots < 1 ||
    !Number.isSafeInteger(owners * slots) ||
    options.items.length > 32768
  ) {
    throw new Error('Invalid inventory capacity');
  }
  const ids: string[] = [];
  const indices = new Map<string, number>();
  const stacks = new Uint16Array(options.items.length);
  for (let i = 0; i < options.items.length; i += 1) {
    const definition = options.items[i];
    const stack = definition.stack ?? 1;
    if (
      typeof definition.id !== 'string' ||
      indices.has(definition.id) ||
      !Number.isInteger(stack) ||
      stack < 1 ||
      stack > 65535
    ) {
      throw new Error('Invalid inventory item');
    }
    ids.push(definition.id);
    indices.set(definition.id, i);
    stacks[i] = stack;
  }
  const invalidId = new Error(`Unknown item; known ids: ${ids.join(', ')}`);
  const invalidArgument = new Error('Invalid inventory owner, slot, item index or amount');
  const invalidState = new Error('Malformed inventory snapshot');
  const items = new Int16Array(owners * slots);
  const counts = new Uint16Array(items.length);
  const cleared = new Float64Array(ids.length);
  items.fill(-1);
  /**
   * Resolve and validate an item index.
   *
   * @param value Item id or index.
   * @returns The item index.
   */
  function resolve(value: string | number): number {
    if (typeof value === 'string') {
      const index = indices.get(value);
      if (index === undefined) throw invalidId;
      return index;
    }
    if (!Number.isInteger(value) || value < 0 || value >= ids.length) throw invalidArgument;
    return value;
  }
  /**
   * Validate an owner and find its slot range.
   *
   * @param owner Owner index.
   * @returns The first slot offset.
   */
  function ownerIndex(owner: number): number {
    if (!Number.isInteger(owner) || owner < 0 || owner >= owners) throw invalidArgument;
    return owner * slots;
  }
  /**
   * Validate and locate a slot.
   *
   * @param owner Owner index.
   * @param slot Slot index within the owner.
   * @returns The storage offset.
   */
  function slotIndex(owner: number, slot: number): number {
    const base = ownerIndex(owner);
    if (!Number.isInteger(slot) || slot < 0 || slot >= slots) throw invalidArgument;
    return base + slot;
  }
  /**
   * Validate an item amount.
   *
   * @param amount Number of items.
   */
  function checkAmount(amount: number): void {
    if (!Number.isSafeInteger(amount) || amount < 0) throw invalidArgument;
  }
  /**
   * Count an item in one slot range.
   *
   * @param base First slot offset.
   * @param item Item index.
   * @returns The total count.
   */
  function total(base: number, item: number): number {
    let result = 0;
    for (let i = base; i < base + slots; i += 1) if (items[i] === item) result += counts[i];
    return result;
  }
  /**
   * Count available space for an item.
   *
   * @param base First slot offset.
   * @param item Item index.
   * @returns The available capacity.
   */
  function capacity(base: number, item: number): number {
    let result = 0;
    for (let i = base; i < base + slots; i += 1) {
      if (items[i] === -1) result += stacks[item];
      else if (items[i] === item) result += stacks[item] - counts[i];
    }
    return result;
  }
  /**
   * Insert into stacks before empty slots.
   *
   * @param base First slot offset.
   * @param item Item index.
   * @param amount Requested amount.
   * @returns The overflow.
   */
  function insert(base: number, item: number, amount: number): number {
    for (let pass = 0; pass < 2; pass += 1) {
      for (let i = base; i < base + slots && amount > 0; i += 1) {
        if (items[i] !== (pass === 0 ? item : -1)) continue;
        const added = Math.min(amount, stacks[item] - counts[i]);
        if (added === 0) continue;
        items[i] = item;
        counts[i] += added;
        amount -= added;
      }
    }
    return amount;
  }
  /**
   * Remove a previously checked amount from highest slots first.
   *
   * @param base First slot offset.
   * @param item Item index.
   * @param amount Amount to remove.
   */
  function take(base: number, item: number, amount: number): void {
    for (let i = base + slots - 1; i >= base && amount > 0; i -= 1) {
      if (items[i] !== item) continue;
      const removed = Math.min(amount, counts[i]);
      counts[i] -= removed;
      amount -= removed;
      if (counts[i] === 0) items[i] = -1;
    }
  }
  return {
    item: resolve,
    itemId(index) {
      return ids[resolve(index)];
    },
    add(owner, value, amount = 1) {
      const base = ownerIndex(owner);
      const item = resolve(value);
      checkAmount(amount);
      const overflow = insert(base, item, amount);
      if (overflow !== amount) onChange?.(owner, item, total(base, item));
      return overflow;
    },
    remove(owner, value, amount = 1) {
      const base = ownerIndex(owner);
      const item = resolve(value);
      checkAmount(amount);
      if (total(base, item) < amount) return false;
      take(base, item, amount);
      if (amount > 0) onChange?.(owner, item, total(base, item));
      return true;
    },
    count(owner, value) {
      return total(ownerIndex(owner), resolve(value));
    },
    has(owner, value, amount = 1) {
      checkAmount(amount);
      return total(ownerIndex(owner), resolve(value)) >= amount;
    },
    slotItem(owner, slot) {
      return items[slotIndex(owner, slot)];
    },
    slotCount(owner, slot) {
      return counts[slotIndex(owner, slot)];
    },
    move(owner, fromSlot, toSlot) {
      const from = slotIndex(owner, fromSlot);
      const to = slotIndex(owner, toSlot);
      if (from === to) return;
      if (items[from] !== -1 && items[from] === items[to]) {
        const moved = Math.min(counts[from], stacks[items[to]] - counts[to]);
        counts[from] -= moved;
        counts[to] += moved;
        if (counts[from] === 0) items[from] = -1;
      } else {
        const item = items[from];
        const count = counts[from];
        items[from] = items[to];
        counts[from] = counts[to];
        items[to] = item;
        counts[to] = count;
      }
    },
    clear(owner) {
      const base = ownerIndex(owner);
      // Clear all slots before callbacks, retaining totals in factory scratch storage.
      for (let item = 0; item < ids.length; item += 1) cleared[item] = total(base, item);
      items.fill(-1, base, base + slots);
      counts.fill(0, base, base + slots);
      for (let item = 0; item < ids.length; item += 1) {
        if (cleared[item] > 0) onChange?.(owner, item, 0);
      }
    },
    transfer(fromOwner, toOwner, value, amount) {
      const from = ownerIndex(fromOwner);
      const to = ownerIndex(toOwner);
      const item = resolve(value);
      checkAmount(amount);
      if (total(from, item) < amount) return false;
      if (from === to || amount === 0) return true;
      if (capacity(to, item) < amount) return false;
      take(from, item, amount);
      insert(to, item, amount);
      const fromTotal = total(from, item);
      const toTotal = total(to, item);
      if (fromOwner < toOwner) {
        onChange?.(fromOwner, item, fromTotal);
        onChange?.(toOwner, item, toTotal);
      } else {
        onChange?.(toOwner, item, toTotal);
        onChange?.(fromOwner, item, fromTotal);
      }
      return true;
    },
    reset() {
      items.fill(-1);
      counts.fill(0);
    },
    snapshot() {
      return { items: Array.from(items), counts: Array.from(counts) };
    },
    restore(state) {
      if (typeof state !== 'object' || state === null) throw invalidState;
      const data = state as { items?: unknown; counts?: unknown };
      if (
        !Array.isArray(data.items) ||
        !Array.isArray(data.counts) ||
        data.items.length !== items.length ||
        data.counts.length !== counts.length
      )
        throw invalidState;
      for (let i = 0; i < items.length; i += 1) {
        const item: unknown = data.items[i];
        const count: unknown = data.counts[i];
        if (
          typeof item !== 'number' ||
          !Number.isInteger(item) ||
          item < -1 ||
          item >= ids.length ||
          typeof count !== 'number' ||
          !Number.isInteger(count) ||
          count < 0 ||
          (item === -1 ? count !== 0 : count < 1 || count > stacks[item])
        )
          throw invalidState;
      }
      items.set(data.items as number[]);
      counts.set(data.counts as number[]);
    },
  };
}
