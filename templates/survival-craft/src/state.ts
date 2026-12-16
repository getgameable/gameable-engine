import { actors, type ActorHandle } from 'gameable';
export function camp(): ActorHandle {
  return actors.named('camp')!;
}
export function distance(x: number, z: number): number {
  return x * x + z * z;
}
export function burning(): boolean {
  const c = camp();
  return Boolean(c.state.fire) && Number(c.state.fuel) > 0;
}
export function sheltered(x: number, z: number): boolean {
  return burning() && distance(x, z) <= 16;
}

export function named(name: string): ActorHandle<Record<string, unknown>> | null {
  return actors.named(name) as ActorHandle<Record<string, unknown>> | null;
}
