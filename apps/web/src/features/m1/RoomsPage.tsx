import { ROOMS_PAGE_SIZE } from "@campus/contracts";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Input, Pagination, Segmented } from "antd";
import { useEffect } from "react";
import { Link, useLocation, useSearchParams } from "react-router";
import { adminHome } from "./admin/admin.model";
import { useMyPermissions } from "./admin/useMyPermissions";
import { fetchRoomBuildings, fetchRooms } from "./api";
import { LoadError } from "./LoadError";
import { M1Page } from "./M1Page";
import {
  buildingOptions,
  emptyListText,
  pageCount,
  readRoomSearch,
  writeRoomSearch,
} from "./rooms.model";
import { TimeBar } from "./TimeBar";
import { openDuring } from "./time-window.model";
import { useTimeWindow } from "./useTimeWindow";

/**
 * REQ-M1-07: search rooms by keyword and building; visibility (REQ-M1-02) is enforced by the
 * API. Rooms report how many seats are free in the chosen window (REQ-M1-11). The server sends
 * 20 rooms a page (TASK-016); the window, the search and the page travel in the URL into the
 * floor plan and back. Drawn in design B (REQ-M1-13).
 */
export function RoomsPage() {
  const [params, setParams] = useSearchParams();
  const search = readRoomSearch(params);
  const time = useTimeWindow();
  const location = useLocation();
  // Only for who may manage something right now (TASK-040); students see no way in.
  const manage = adminHome(useMyPermissions().permissions);
  const rooms = useQuery({
    queryKey: ["m1", "rooms", search, time.slotRange],
    queryFn: () =>
      fetchRooms({
        keyword: search.keyword || undefined,
        building: search.building || undefined,
        page: search.page,
        pageSize: ROOMS_PAGE_SIZE,
        ...time.slotRange,
      }),
    // A new start, keyword, building or page keeps the current list until the next one loads.
    placeholderData: keepPreviousData,
  });
  const allBuildings = useQuery({
    queryKey: ["m1", "rooms", "buildings"],
    queryFn: fetchRoomBuildings,
  });
  const buildings = buildingOptions(allBuildings.data ?? [], search.building);
  const shown = rooms.data?.data ?? [];
  const total = rooms.data?.meta.total ?? 0;
  const pages = pageCount(total, ROOMS_PAGE_SIZE);
  const changeSearch = (change: Parameters<typeof writeRoomSearch>[1]) =>
    setParams((prev) => writeRoomSearch(prev, change), { replace: true });
  // A page past the end (fewer rooms since the link was made) moves to the last one.
  const beyond = rooms.data !== undefined && !rooms.isPlaceholderData && search.page > pages;
  useEffect(() => {
    if (beyond) setParams((prev) => writeRoomSearch(prev, { page: pages }), { replace: true });
  }, [beyond, pages, setParams]);

  return (
    <M1Page labelledBy="rooms-title" className="rooms-page">
      <header className="m1-head">
        <div>
          <p className="m1-head__crumb">
            自习座位预约 · <Link to="/m1/reservations">我的预约</Link>
            {manage ? (
              <>
                {" "}
                · <Link to={manage}>管理</Link>
              </>
            ) : null}
          </p>
          <h1 id="rooms-title" className="m1-head__title">
            自习室
          </h1>
          <p className="m1-head__lede">
            先选什么时候来，再挑一间有空位的自习室。这里只列出你能使用的自习室。
          </p>
        </div>
        <Input.Search
          // Back and forward change the keyword in the URL; the box follows it.
          key={search.keyword}
          allowClear
          defaultValue={search.keyword}
          placeholder="按名称或编号搜索"
          className="rooms-search"
          onSearch={(value) => changeSearch({ keyword: value })}
          aria-label="搜索自习室"
        />
      </header>

      <TimeBar
        window={time.window}
        onChange={time.setWindow}
        settings={time.settings}
        now={time.now}
      />

      {buildings.length > 1 || search.building ? (
        <div className="rooms-buildings">
          <Segmented<string>
            value={search.building}
            onChange={(building) => changeSearch({ building })}
            options={[
              { label: "全部楼宇", value: "" },
              ...buildings.map((name) => ({ label: name, value: name })),
            ]}
            aria-label="按楼宇筛选"
          />
        </div>
      ) : null}

      {rooms.isPending ? <p className="state">正在加载自习室…</p> : null}
      {rooms.isError ? (
        <LoadError what="自习室" error={rooms.error} onRetry={() => rooms.refetch()} />
      ) : null}
      {rooms.data && shown.length === 0 && !beyond ? (
        <p className="state">{emptyListText(search)}</p>
      ) : null}
      {shown.length > 0 ? (
        <ul className="room-list" aria-busy={rooms.isPlaceholderData || undefined}>
          {shown.map((room) => {
            const free = room.freeSeatCount;
            const share = free === undefined || room.seatCount === 0 ? 0 : free / room.seatCount;
            const open = openDuring(room, time.slotRange, time.settings.timezone);
            return (
              <li key={room.id}>
                <Link
                  to={{ pathname: `/m1/rooms/${room.id}`, search: location.search }}
                  className="room-card"
                  data-room-code={room.code}
                  data-free={free}
                  data-closed={open ? undefined : "true"}
                >
                  <span className="room-card__top">
                    <span>{room.code}</span>
                    <span
                      className="room-card__dept"
                      data-scope={room.departmentId ? "department" : "campus"}
                    >
                      {room.departmentId ? "本院系专用" : "全校开放"}
                    </span>
                  </span>
                  <h2 className="room-card__name">{room.name}</h2>
                  <span className="room-card__meta">
                    {room.building} · {room.floor} 层 · {room.openFrom}–{room.openTo} 开放
                  </span>
                  {open ? (
                    <span className="room-card__free" data-empty={free === 0}>
                      <span>
                        空座 <b>{free ?? "–"}</b> / {room.seatCount}
                      </span>
                      <span className="room-card__meter" aria-hidden="true">
                        <span
                          className="room-card__meter-fill"
                          style={{ width: `${Math.round(share * 100)}%` }}
                        />
                      </span>
                    </span>
                  ) : (
                    <span className="room-card__free" data-closed="true">
                      这个时间不开放
                    </span>
                  )}
                </Link>
              </li>
            );
          })}
        </ul>
      ) : null}
      {total > ROOMS_PAGE_SIZE ? (
        <nav className="rooms-pages" aria-label="自习室分页">
          <Pagination
            current={Math.min(search.page, pages)}
            pageSize={ROOMS_PAGE_SIZE}
            total={total}
            showSizeChanger={false}
            showTotal={(count) => `共 ${count} 间`}
            onChange={(page) => {
              setParams((prev) => writeRoomSearch(prev, { page }));
              window.scrollTo({ top: 0 });
            }}
          />
        </nav>
      ) : null}
    </M1Page>
  );
}
