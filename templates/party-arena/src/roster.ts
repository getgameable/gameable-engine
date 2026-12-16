import { playerStateOf, setTeam, type GameContext } from 'gameable';
export interface Entry {
  id: number;
  name: string;
  isBot: boolean;
  alive: boolean;
  points: number;
  role: string;
  team: number;
  entity: number;
  place: number;
}
export const roster: Entry[] = ['You', 'Pip', 'Wisp', 'Reed', 'Mica', 'Fern'].map((name, id) => ({
  id,
  name,
  isBot: id !== 0,
  alive: true,
  points: 0,
  role: '',
  team: 0,
  entity: 0,
  place: 0,
}));
// Room swap point: replace this mapping when real room seats replace bot entries.
export function seatFor(entry: Entry): number | null {
  return entry.isBot ? null : entry.id;
}
export function syncSeats(ctx: GameContext): void {
  for (let i = 0; i < roster.length; i++) {
    const entry = roster[i],
      seat = seatFor(entry);
    if (seat === null) continue;
    setTeam(ctx, seat, entry.team);
    const state = playerStateOf(seat);
    if (state) state.props.score = entry.points;
  }
}
export function aliveCount(): number {
  let count = 0;
  for (let i = 0; i < roster.length; i++) if (roster[i].alive) count++;
  return count;
}
export function eliminate(entity: number): void {
  for (let i = 0; i < roster.length; i++) {
    const entry = roster[i];
    if (entry.entity === entity && entry.alive) {
      entry.place = aliveCount();
      entry.alive = false;
      return;
    }
  }
}
