import { describe, expect, it } from "vitest";
import { buildingOptions, inBuilding, readRoomSearch, writeRoomSearch } from "./rooms.model";

const rooms = [
  { id: "a", building: "逸夫楼" },
  { id: "b", building: "图书馆" },
  { id: "c", building: "图书馆" },
];

describe("room search in the URL", () => {
  it("reads the keyword and building, empty when absent", () => {
    expect(readRoomSearch(new URLSearchParams("q=+301+&building=图书馆"))).toEqual({
      keyword: "301",
      building: "图书馆",
    });
    expect(readRoomSearch(new URLSearchParams(""))).toEqual({ keyword: "", building: "" });
  });

  it("writes only what changed, removes emptied values and keeps the time window", () => {
    const params = new URLSearchParams("date=2026-11-10&start=10:00&q=301");
    const next = writeRoomSearch(params, { building: "图书馆" });
    expect(readRoomSearch(next)).toEqual({ keyword: "301", building: "图书馆" });
    expect(next.get("start")).toBe("10:00");
    expect(writeRoomSearch(next, { keyword: "  ", building: "" }).toString()).toBe(
      "date=2026-11-10&start=10%3A00",
    );
  });
});

describe("buildingOptions and inBuilding", () => {
  it("lists each building once, keeping the chosen one even when no listed room is in it", () => {
    expect(buildingOptions(rooms, "")).toEqual(["图书馆", "逸夫楼"]);
    expect(buildingOptions(rooms.slice(1), "逸夫楼")).toEqual(["图书馆", "逸夫楼"]);
  });

  it("keeps the rooms of the chosen building, or all when none is chosen", () => {
    expect(inBuilding(rooms, "图书馆").map((r) => r.id)).toEqual(["b", "c"]);
    expect(inBuilding(rooms, "").map((r) => r.id)).toEqual(["a", "b", "c"]);
  });
});
