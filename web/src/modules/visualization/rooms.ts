/** The room the floor map opens on when the address names none: the white space with the most equipment, else the fullest room. */
export function defaultRoom<R extends { spaceType: string; itemCount: number }>(rooms: ReadonlyArray<R>): R | undefined {
  const fullest = (list: ReadonlyArray<R>) => list.reduce<R | undefined>((best, r) => (!best || r.itemCount > best.itemCount ? r : best), undefined);
  return fullest(rooms.filter((r) => r.spaceType === "white" && r.itemCount > 0)) ?? fullest(rooms.filter((r) => r.itemCount > 0)) ?? rooms[0];
}
