import { MAX_ROOM_PAGE } from "@campus/contracts";

/**
 * Search state of the room list kept in the URL (REQ-M1-07), so the floor plan links back to it.
 * `page` is 1-based (TASK-016, 组长 2026-12-24: 页码写进网址).
 */
export interface RoomSearch {
  keyword: string;
  building: string;
  page: number;
}

const PARAM_KEYWORD = "q";
const PARAM_BUILDING = "building";
const PARAM_PAGE = "page";

export function readRoomSearch(params: URLSearchParams): RoomSearch {
  const page = Number(params.get(PARAM_PAGE));
  return {
    keyword: (params.get(PARAM_KEYWORD) ?? "").trim(),
    building: params.get(PARAM_BUILDING) ?? "",
    page: Number.isInteger(page) && page > 1 ? page : 1,
  };
}

/**
 * New params with `change` applied; an empty value removes its param, others are kept. A new
 * keyword or building starts again from the first page; page 1 is left out of the URL.
 */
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
  if (change.page !== undefined) set(PARAM_PAGE, change.page > 1 ? String(change.page) : "");
  else if (change.keyword !== undefined || change.building !== undefined) next.delete(PARAM_PAGE);
  return next;
}

/**
 * The buildings to filter by, in Chinese collation order: every building the caller may use,
 * plus the chosen one even when it no longer has a room, so it can still be switched off.
 */
export function buildingOptions(buildings: readonly string[], chosen: string): string[] {
  const names = new Set(buildings);
  if (chosen) names.add(chosen);
  return [...names].sort((a, b) => a.localeCompare(b, "zh-CN"));
}

/** Pages needed for `total` rooms; at least 1, so an empty list is page 1 of 1. */
/**
 * Every item of a paged list, asked for page by page until the total is in hand, a page comes
 * back empty or `maxPages` is reached (TASK-016). M2's booking form lists every room this way.
 */
export async function collectPages<T>(
  fetchPage: (page: number) => Promise<{ data: readonly T[]; meta: { total: number } }>,
  maxPages: number = MAX_ROOM_PAGE,
): Promise<T[]> {
  let all: T[] = [];
  for (let page = 1; page <= maxPages; page += 1) {
    const { data, meta } = await fetchPage(page);
    all = [...all, ...data];
    if (data.length === 0 || all.length >= meta.total) break;
  }
  return all;
}

export function pageCount(total: number, pageSize: number): number {
  return Math.max(1, Math.ceil(total / pageSize));
}

/** What to say when a page has no room, by what the student searched for. */
export function emptyListText(search: Pick<RoomSearch, "keyword" | "building">): string {
  if (search.building && search.keyword) {
    return `${search.building}没有和"${search.keyword}"匹配的自习室，看看别的楼吧。`;
  }
  if (search.building) return `${search.building}没有你能用的自习室，看看别的楼吧。`;
  if (search.keyword) return "没有匹配的自习室，换个关键词试试。";
  return "现在没有你能用的自习室。";
}
