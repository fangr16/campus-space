import type { SeatDto } from "@campus/contracts";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { App as AntApp, Button, Segmented } from "antd";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useLocation, useParams } from "react-router";
import {
  cancelReservation,
  createReservation,
  fetchMyReservations,
  fetchRoomOccupancy,
  fetchRoomSeats,
} from "./api";
import { LoadError } from "./LoadError";
import { M1Page } from "./M1Page";
import { cancelPrompt } from "./my-reservations.model";
import { describeError } from "./reservation.model";
import { SeatList } from "./SeatList";
import { SeatMap } from "./SeatMap";
import { SelectionCard } from "./SelectionCard";
import { hasPowerParam, type PowerFilter, summarizeSeats } from "./seat-grid.model";
import { isSelectable, seatState, stepZoom } from "./seat-map.model";
import { TimeBar } from "./TimeBar";
import {
  allowedSlots,
  clampToRoom,
  defaultSlots,
  describeWindow,
  findOverlapping,
  freeByStart,
  openingRange,
  sameWindow,
  windowRange,
} from "./time-window.model";
import { useRebook } from "./useRebook";
import { useTimeWindow } from "./useTimeWindow";

/** Stand-in hours until the room has loaded; the occupancy query waits for the room anyway. */
const ANY_ROOM = { openFrom: "00:00", openTo: "24:00" };

interface Selection {
  seatId: string;
  slots: number | undefined;
}

/**
 * Time-first reservation (REQ-M1-11) in design B (REQ-M1-13): pick a start (each hour shows how
 * many seats are free then), see the floor plan (REQ-M1-10) coloured by availability, click a
 * free seat, pick a duration the seat allows and confirm; click your own seat to release it.
 * The power filter (REQ-M1-09) and a list view for small screens sit in the toolbar. "再约"
 * from the history arrives with the seat and length in the URL (REQ-M1-07, useRebook).
 */
export function RoomSeatsPage() {
  const { id = "" } = useParams();
  const location = useLocation();
  const { message } = AntApp.useApp();
  const queryClient = useQueryClient();
  const time = useTimeWindow();
  const [filter, setFilter] = useState<PowerFilter>("all");
  const [selection, setSelection] = useState<Selection | null>(null);
  const [zoom, setZoom] = useState(1);
  const pick = useCallback((seatId: string, slots: number) => setSelection({ seatId, slots }), []);
  const rebook = useRebook(time.settings, time.settingsSettled, pick);

  const result = useQuery({
    queryKey: ["m1", "room-seats", id, filter, time.horizon],
    queryFn: () => fetchRoomSeats(id, { hasPower: hasPowerParam(filter), ...time.horizon }),
    enabled: id.length > 0,
    // Changing the start keeps the current plan on screen (and focus in the time bar) while
    // the new availability loads; the stale plan is only dimmed.
    placeholderData: keepPreviousData,
  });
  const mine = useQuery({
    queryKey: ["m1", "reservations", "me"],
    queryFn: () => fetchMyReservations(),
  });

  // A start from the URL or the room list may fall outside this room's hours; snap it.
  const room = result.data?.room;
  const occupancy = useQuery({
    queryKey: ["m1", "occupancy", id, time.window.day],
    queryFn: () =>
      fetchRoomOccupancy(id, openingRange(time.window.day, room ?? ANY_ROOM, time.settings)),
    // Wait for this room's hours (the seats query may still show the previous room), and keep
    // the old bars while another day loads so the time bar does not jump.
    enabled: room?.id === id,
    placeholderData: keepPreviousData,
  });
  const freeAt = useMemo(
    () => (occupancy.data ? freeByStart(occupancy.data.slots, time.settings.timezone) : undefined),
    [occupancy.data, time.settings.timezone],
  );
  useEffect(() => {
    // A pending "再约" is about to move the start; snapping now could overwrite that move.
    if (!room || rebook.pending) return;
    const clamped = clampToRoom(time.window, room, time.settings, time.now);
    if (!sameWindow(clamped, time.window)) time.setWindow(clamped);
  }, [room, rebook.pending, time.window, time.settings, time.now, time.setWindow]);

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["m1"] });
  const reserve = useMutation({
    mutationFn: ({ seat, slots }: { seat: SeatDto; slots: number }) =>
      createReservation({ seatId: seat.id, ...windowRange(time.window, time.settings, slots) }),
    onSuccess: (dto) => {
      message.success(`${dto.roomName} ${dto.seatCode} 号座已预约`);
      setSelection(null);
      rebook.dismiss();
      refresh();
    },
  });
  const release = useMutation({
    mutationFn: (seat: SeatDto) => {
      const refId = seat.availability?.refId;
      if (!refId) throw new Error("not the caller's seat");
      return cancelReservation(refId);
    },
    onSuccess: (dto) => {
      message.success(`${dto.roomName} ${dto.seatCode} 号座的预约已取消`);
      setSelection(null);
      refresh();
    },
  });

  if (result.isPending || result.isError) {
    return (
      <M1Page labelledBy="seats-title" className="seats-page">
        <header className="m1-head">
          <div>
            <p className="m1-head__crumb">
              <Link to={{ pathname: "/m1/rooms", search: location.search }}>自习室</Link>
            </p>
            <h1 id="seats-title" className="m1-head__title">
              自习室座位
            </h1>
          </div>
        </header>
        {result.isPending ? (
          <p className="state">正在加载座位…</p>
        ) : (
          <LoadError what="这间自习室" error={result.error} onRetry={() => result.refetch()} />
        )}
      </M1Page>
    );
  }

  const { seats, outlets } = result.data;
  const summary = summarizeSeats(seats, filter);
  const free = seats.filter((s) => seatState(s) === "FREE").length;
  // A seat selected as free may have become taken after a start change or a refetch.
  const selectedSeat = seats.find((s) => s.id === selection?.seatId);
  const selected = selectedSeat && isSelectable(selectedSeat) ? selectedSeat : null;
  const allowed = selected
    ? allowedSlots(time.window, result.data.room, time.settings, selected.availability?.freeUntil)
    : [];
  const slots =
    selection?.slots !== undefined && allowed.includes(selection.slots)
      ? selection.slots
      : undefined;
  const held = findOverlapping(mine.data ?? [], time.slotRange);
  const own = selected ? mine.data?.find((r) => r.id === selected.availability?.refId) : undefined;
  // The whole window the student is about to book, once a duration is chosen.
  const heldInWindow =
    slots === undefined
      ? held
      : findOverlapping(mine.data ?? [], windowRange(time.window, time.settings, slots));
  const error = reserve.error
    ? describeError(reserve.error, "预约失败，请稍后再试")
    : release.error
      ? describeError(release.error, "取消失败，请稍后再试")
      : null;

  const select = (seat: SeatDto) => {
    reserve.reset();
    release.reset();
    const options = allowedSlots(
      time.window,
      result.data.room,
      time.settings,
      seat.availability?.freeUntil,
    );
    setSelection({ seatId: seat.id, slots: defaultSlots(options) });
  };
  const hoursLabel = (n: number) => `${(n * time.settings.slotMinutes) / 60} 小时`;

  return (
    <M1Page labelledBy="seats-title" className="seats-page">
      <header className="m1-head">
        <div>
          <p className="m1-head__crumb">
            <Link to={{ pathname: "/m1/rooms", search: location.search }}>自习室</Link> ›{" "}
            {result.data.room.building} · <Link to="/m1/reservations">我的预约</Link>
          </p>
          <h1 id="seats-title" className="m1-head__title">
            {result.data.room.name}
          </h1>
          <p className="m1-head__lede">
            {result.data.room.code} · {result.data.room.floor} 层 · {result.data.room.openFrom}–
            {result.data.room.openTo} 开放 · {result.data.room.seatCount} 个座位 · 每次最多{" "}
            {time.settings.maxHours} 小时
          </p>
        </div>
      </header>

      <TimeBar
        window={time.window}
        onChange={time.setWindow}
        settings={time.settings}
        now={time.now}
        room={result.data.room}
        freeByStart={freeAt}
        seatCount={occupancy.data?.seatCount}
        occupancyFailed={occupancy.isError}
      />

      {rebook.note ? (
        <p className="seats-page__rebook" role="status" data-testid="rebook-note">
          <span>{rebook.note}</span>
          <Button type="link" size="small" onClick={rebook.dismiss}>
            知道了
          </Button>
        </p>
      ) : null}

      {held ? (
        <p className="seats-page__held" role="status" data-testid="held-banner">
          {held.roomId === id
            ? `这个时间你已预约本室 ${held.seatCode} 号座，点击它可以取消。`
            : `这个时间你已在 ${held.roomName} 预约 ${held.seatCode} 号座，一人一时段只能持有一个座位。`}{" "}
          <Link to="/m1/reservations">查看我的预约</Link>
        </p>
      ) : null}

      <div
        className="seats-layout"
        data-selected={selected !== null}
        data-loading={result.isPlaceholderData}
      >
        <div className="m1-card">
          <div className="seats-toolbar">
            <p className="seats-summary" data-testid="seat-summary">
              <span className="seats-summary__main">
                {describeWindow(time.window, time.settings)}空闲 <b>{free}</b> / {summary.shown}
              </span>
              <span className="seats-summary__more">
                显示 {summary.shown} 个 · 插座覆盖范围内 {summary.powered} 个
              </span>
            </p>
            <div className="seats-toolbar__controls">
              <Segmented<PowerFilter>
                value={filter}
                onChange={setFilter}
                options={[
                  { label: "全部座位", value: "all" },
                  { label: "靠近插座", value: "power" },
                ]}
                aria-label="座位筛选"
              />
              <Segmented<"map" | "list">
                value={time.view}
                onChange={time.setView}
                options={[
                  { label: "平面图", value: "map" },
                  { label: "列表", value: "list" },
                ]}
                aria-label="视图"
              />
              {time.view === "map" ? (
                <span className="seats-toolbar__zoom">
                  <Button
                    size="small"
                    onClick={() => setZoom(stepZoom(zoom, -1))}
                    aria-label="缩小"
                  >
                    −
                  </Button>
                  <Button size="small" onClick={() => setZoom(stepZoom(zoom, 1))} aria-label="放大">
                    +
                  </Button>
                  <Button size="small" onClick={() => setZoom(1)} disabled={zoom === 1}>
                    适应
                  </Button>
                </span>
              ) : null}
            </div>
          </div>
          {seats.length === 0 ? (
            <p className="state">没有符合条件的座位。</p>
          ) : time.view === "list" ? (
            <SeatList
              seats={seats}
              timeZone={time.settings.timezone}
              selectedSeatId={selected?.id ?? null}
              onSelectSeat={select}
            />
          ) : (
            <SeatMap
              room={result.data.room}
              seats={seats}
              outlets={outlets}
              timeZone={time.settings.timezone}
              selectedSeatId={selected?.id ?? null}
              onSelectSeat={select}
              zoom={zoom}
            />
          )}
        </div>
        {selected ? (
          <SelectionCard
            seat={selected}
            timeZone={time.settings.timezone}
            startLabel={describeWindow(time.window, time.settings)}
            endLabel={
              slots === undefined ? null : describeWindow(time.window, time.settings, slots)
            }
            allowedSlots={allowed}
            slots={slots}
            onSlotsChange={(next) => setSelection({ seatId: selected.id, slots: next })}
            slotsLabel={hoursLabel}
            pending={reserve.isPending || release.isPending}
            error={error}
            onReserve={() => {
              if (slots !== undefined) reserve.mutate({ seat: selected, slots });
            }}
            onCancelReservation={() => release.mutate(selected)}
            cancel={own ? cancelPrompt(own, time.now) : undefined}
            holdsAnother={Boolean(heldInWindow) && heldInWindow?.seatId !== selected.id}
            onClose={() => setSelection(null)}
          />
        ) : (
          <aside className="seats-tip" aria-label="预约提示">
            <p>
              在平面图上点一个<b>空闲</b>的座位，这里会显示它能坐到几点，选好时长就能预约。
            </p>
            <p>开始前 15 分钟会提醒你；开始后 15 分钟内要签到，否则自动取消并记一次违约。</p>
            <p>来不了就在签到截止前取消，不记违约。</p>
          </aside>
        )}
      </div>
    </M1Page>
  );
}
