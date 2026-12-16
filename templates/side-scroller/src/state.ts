/** Mutable round state is reset in init, including after a guest snapshot.
 * @example round.lives = 3;
 */
export const round = { lives: 3, checkpoint: 0, won: false, jumps: 0, immune: 0 };
