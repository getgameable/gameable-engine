/** Largest authored board; the final solved board completes the game. */
export const MAX_SIZE = 6;
/** Bounded undo storage, allocated once at initialization. */
export const MAX_MOVES = 4096;

/** Engine-independent puzzle state. Row-major cells use the current board size. */
export interface Puzzle {
  size: number;
  level: number;
  moves: number;
  cells: Uint8Array;
  history: Uint8Array;
  seed: number;
}

/** Create a reproducible, solvable 3×3 board from the runtime seed. */
export function createPuzzle(seed: number): Puzzle {
  const state: Puzzle = {
    size: 3,
    level: 1,
    moves: 0,
    cells: new Uint8Array(MAX_SIZE * MAX_SIZE),
    history: new Uint8Array(MAX_MOVES),
    seed: seed >>> 0 || 1,
  };
  scramble(state);
  return state;
}

/** Toggle the selected cell and its orthogonal neighbours, without row wrapping. */
export function toggle(cells: Uint8Array, size: number, index: number): void {
  if (!Number.isInteger(index) || index < 0 || index >= size * size) return;
  cells[index] ^= 1;
  if (index >= size) cells[index - size] ^= 1;
  if (index + size < size * size) cells[index + size] ^= 1;
  if (index % size > 0) cells[index - 1] ^= 1;
  if (index % size < size - 1) cells[index + 1] ^= 1;
}

/** A win means every active light is off. */
export function solved(state: Puzzle): boolean {
  for (let i = 0; i < state.size * state.size; i++) if (state.cells[i]) return false;
  return true;
}

/** Apply one move, recording undo; solved boards and invalid actions are inert. */
export function act(state: Puzzle, index: number): boolean {
  if (
    !Number.isInteger(index) ||
    index < 0 ||
    index >= state.size * state.size ||
    state.moves === MAX_MOVES ||
    solved(state)
  )
    return false;
  state.history[state.moves++] = index;
  toggle(state.cells, state.size, index);
  return true;
}

/** Undo also works on the win screen, restoring the move counter. */
export function undo(state: Puzzle): boolean {
  if (state.moves === 0) return false;
  toggle(state.cells, state.size, state.history[--state.moves]);
  return true;
}

/** Advance only after a win, up to the authored 6×6 finale. */
export function nextLevel(state: Puzzle): boolean {
  if (!solved(state) || state.size === MAX_SIZE) return false;
  state.size++;
  state.level++;
  state.moves = 0;
  scramble(state);
  return true;
}

/** Generate by legal moves from all-off so every board has a solution. */
function scramble(state: Puzzle): void {
  state.cells.fill(0);
  for (let i = 0; i < state.size * state.size; i++) {
    let seed = state.seed;
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    state.seed = seed >>> 0;
    if ((seed & 1) !== 0) toggle(state.cells, state.size, i);
  }
  if (solved(state)) toggle(state.cells, state.size, 0);
}
