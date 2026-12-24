/** Search state of the room list kept in the URL (REQ-M1-07), so the floor plan links back to it. */
export interface RoomSearch {
  keyword: string;
  building: string;
}

const PARAM_KEYWORD = "q";
const PARAM_BUILDING = "building";

export function readRoomSearch(params: URLSearchParams): RoomSearch {
  return {
    keyword: (params.get(PARAM_KEYWORD) ?? "").trim(),
    building: params.get(PARAM_BUILDING) ?? "",
  };
}

/** New params with `change` applied; an empty value removes its param, others are kept. */
export function writeRoomSearch(
  params: URLSearchParams,
  change: Partial<RoomSearch>,
): URLSearchParams {
  const next = new URLSearchParams(params);
  const set = (key: string, value: string | undefined) => {
    if (value === undefined) return;
    if (value) next.set(key, value);
    else next.delete(key);
  };
  set(PARAM_KEYWORD, change.keyword?.trim());
  set(PARAM_BUILDING, change.building);
  return next;
}

/**
 * The buildings to filter by, in Chinese collation order: those of the listed rooms, plus the
 * chosen one even when the keyword leaves none of its rooms, so it can still be switched off.
 */
export function buildingOptions(
  rooms: ReadonlyArray<{ building: string }>,
  chosen: string,
): string[] {
  const names = new Set(rooms.map((room) => room.building));
  if (chosen) names.add(chosen);
  return [...names].sort((a, b) => a.localeCompare(b, "zh-CN"));
}

/** The rooms in the chosen building, or all of them when none is chosen. */
export function inBuilding<T extends { building: string }>(
  rooms: ReadonlyArray<T>,
  building: string,
): T[] {
  return building ? rooms.filter((room) => room.building === building) : [...rooms];
}
