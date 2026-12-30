import { Permission } from "@campus/contracts";
import { useQuery } from "@tanstack/react-query";
import { Button, Input } from "antd";
import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { useMyPermissions } from "../../../lib/useMyPermissions";
import { LoadError } from "../LoadError";
import { AdminFrame } from "./AdminFrame";
import { matchRoom, ROOM_READERS } from "./admin.model";
import { adminKeys, fetchAdminRooms } from "./admin-api";

/**
 * Every room for its managers (REQ-M1-02, TASK-014), retired ones last, with what still needs
 * doing: rooms without seats or without a classroom screen are flagged.
 */
export function AdminRoomsPage() {
  const navigate = useNavigate();
  const [keyword, setKeyword] = useState("");
  const mine = useMyPermissions();
  const allowed = mine.hasAny(ROOM_READERS);
  const rooms = useQuery({
    queryKey: adminKeys.rooms,
    queryFn: fetchAdminRooms,
    enabled: allowed,
  });
  const shown = (rooms.data ?? []).filter((room) => matchRoom(room, keyword));

  return (
    <AdminFrame
      title="管理自习室"
      need={ROOM_READERS}
      lede="新建自习室，摆座位和插座，配签到屏幕。改动保存后学生马上能看到。"
      actions={
        <div className="admin-head-actions">
          <Input.Search
            allowClear
            placeholder="按编号、名称或楼宇找"
            aria-label="查找自习室"
            onChange={(event) => setKeyword(event.target.value)}
            className="admin-search"
          />
          {mine.has(Permission.M1_ROOM_MANAGE) ? (
            <Button type="primary" onClick={() => navigate("/m1/admin/rooms/new")}>
              新建自习室
            </Button>
          ) : null}
        </div>
      }
    >
      {rooms.isPending && allowed ? <p className="state">正在加载自习室…</p> : null}
      {rooms.isError ? (
        <LoadError what="自习室" error={rooms.error} onRetry={() => rooms.refetch()} />
      ) : null}
      {rooms.data && shown.length === 0 ? (
        <p className="state">
          {rooms.data.length === 0 ? "还没有自习室，先新建一间。" : "没有匹配的自习室。"}
        </p>
      ) : null}
      {shown.length > 0 ? (
        <ul className="admin-rooms">
          {shown.map((room) => (
            <li key={room.id}>
              <Link
                to={`/m1/admin/rooms/${room.id}`}
                className="admin-room"
                data-room-code={room.code}
                data-retired={room.isActive ? undefined : "true"}
              >
                <span className="admin-room__code">{room.code}</span>
                <span className="admin-room__main">
                  <span className="admin-room__name">{room.name}</span>
                  <span className="admin-room__meta">
                    {room.building} · {room.floor} 层 · {room.openFrom}–{room.openTo} ·{" "}
                    {room.departmentId ? `${room.departmentId} 院系专用` : "全校开放"}
                  </span>
                </span>
                <span className="admin-room__counts">
                  <span>
                    <b className="m1-num">{room.seatCount}</b> 个座位
                  </span>
                  <span>
                    <b className="m1-num">{room.outletCount}</b> 个插座
                  </span>
                </span>
                <span className="admin-room__flags">
                  {room.isActive ? null : <span className="admin-flag">已注销</span>}
                  {room.isActive && room.seatCount === 0 ? (
                    <span className="admin-flag" data-tone="todo">
                      还没有座位
                    </span>
                  ) : null}
                  {room.isActive && !room.screenIssuedAt ? (
                    <span className="admin-flag" data-tone="todo">
                      没有签到屏幕
                    </span>
                  ) : null}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
    </AdminFrame>
  );
}
