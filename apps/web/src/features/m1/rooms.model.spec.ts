import { describe, expect, it } from "vitest";
import {
  buildingOptions,
  collectPages,
  emptyListText,
  pageCount,
  readRoomSearch,
  writeRoomSearch,
} from "./rooms.model";

describe("room search in the URL", () => {
  it("reads the keyword, building and page, with defaults when absent or broken", () => {
    expect(readRoomSearch(new URLSearchParams("q=+301+&building=图书馆&page=3"))).toEqual({
      keyword: "301",
      building: "图书馆",
      page: 3,
    });
    expect(readRoomSearch(new URLSearchParams(""))).toEqual({
      keyword: "",
      building: "",
      page: 1,
    });
    for (const page of ["0", "-2", "1.5", "x"]) {
      expect(readRoomSearch(new URLSearchParams(`page=${page}`)).page).toBe(1);
    }
  });

  it("writes only what changed, removes emptied values and keeps the time window", () => {
    const params = new URLSearchParams("date=2026-11-10&start=10:00&q=301");
    const next = writeRoomSearch(params, { building: "图书馆" });
    expect(readRoomSearch(next)).toEqual({ keyword: "301", building: "图书馆", page: 1 });
    expect(next.get("start")).toBe("10:00");
    expect(writeRoomSearch(next, { keyword: "  ", building: "" }).toString()).toBe(
      "date=2026-11-10&start=10%3A00",
    );
  });

  it("keeps the page in the URL, and starts again from page 1 on a new search", () => {
    const onThree = writeRoomSearch(new URLSearchParams("building=图书馆"), { page: 3 });
    expect(onThree.get("page")).toBe("3");
    expect(writeRoomSearch(onThree, { page: 1 }).has("page")).toBe(false);
    expect(writeRoomSearch(onThree, { building: "逸夫楼" }).has("page")).toBe(false);
    expect(writeRoomSearch(onThree, { keyword: "301" }).has("page")).toBe(false);
    // A change of page alone keeps the search.
    expect(readRoomSearch(writeRoomSearch(onThree, { page: 2 }))).toMatchObject({
      building: "图书馆",
      page: 2,
    });
  });
});

describe("buildingOptions", () => {
  it("lists every building once in Chinese order, keeping the chosen one", () => {
    expect(buildingOptions(["逸夫楼", "图书馆"], "")).toEqual(["图书馆", "逸夫楼"]);
    expect(buildingOptions(["图书馆"], "逸夫楼")).toEqual(["图书馆", "逸夫楼"]);
    expect(buildingOptions(["图书馆"], "图书馆")).toEqual(["图书馆"]);
  });
});

describe("pageCount", () => {
  it("rounds up and never says zero pages", () => {
    expect(pageCount(25, 20)).toBe(2);
    expect(pageCount(40, 20)).toBe(2);
    expect(pageCount(41, 20)).toBe(3);
    expect(pageCount(0, 20)).toBe(1);
  });
});

describe("emptyListText", () => {
  it("names what the student searched for", () => {
    expect(emptyListText({ building: "图书馆", keyword: "301" })).toBe(
      '图书馆没有和"301"匹配的自习室，看看别的楼吧。',
    );
    expect(emptyListText({ building: "图书馆", keyword: "" })).toBe(
      "图书馆没有你能用的自习室，看看别的楼吧。",
    );
    expect(emptyListText({ building: "", keyword: "301" })).toBe(
      "没有匹配的自习室，换个关键词试试。",
    );
    expect(emptyListText({ building: "", keyword: "" })).toBe("现在没有你能用的自习室。");
  });
});

describe("collectPages (TASK-016)", () => {
  const pages = [["a", "b"], ["c", "d"], ["e"]];
  const source = (total: number) => async (page: number) => ({
    data: pages[page - 1] ?? [],
    meta: { total, page, pageSize: 2 },
  });

  it("gathers every page until the total is reached", async () => {
    const asked: number[] = [];
    const all = await collectPages(async (page) => {
      asked.push(page);
      return source(5)(page);
    });
    expect(all).toEqual(["a", "b", "c", "d", "e"]);
    expect(asked).toEqual([1, 2, 3]);
  });

  it("stops at an empty page or at the page limit even if the total says more", async () => {
    expect(await collectPages(source(99))).toEqual(["a", "b", "c", "d", "e"]);
    expect(await collectPages(source(99), 2)).toEqual(["a", "b", "c", "d"]);
  });
});
