import { type AdminRoomChange, Permission } from "@campus/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { App as AntApp, Button, Modal, Popconfirm, Tooltip } from "antd";
import { type ReactElement, useCallback, useState } from "react";
import { Link, useParams } from "react-router";
import { ApiClientError } from "../../../lib/api-client";
import { useMyPermissions } from "../../../lib/useMyPermissions";
import { fetchSettings } from "../api";
import { LoadError } from "../LoadError";
import { parseFormSettings } from "../reservation.model";
import { AdminFrame } from "./AdminFrame";
import {
  describeAdminError,
  describeChange,
  hoursChanged,
  isStale,
  ROOM_READERS,
  type RoomFormValues,
  suggestions,
  toFormValues,
  toRoomInput,
} from "./admin.model";
import {
  adminKeys,
  fetchAdminRoom,
  fetchAdminRooms,
  fetchHoursImpact,
  restoreRoom,
  retireRoom,
  updateRoom,
} from "./admin-api";
import { LayoutEditor } from "./LayoutEditor";
import { RoomForm } from "./RoomForm";
import { ScreenDialog } from "./ScreenDialog";

const HOLD = "先保存或放弃平面图的改动";

/**
 * One room for its managers (REQ-M1-02, REQ-M1-10, REQ-M1-05): the floor-plan editor, its
 * details, the classroom screen and retiring it. Details and retiring wait while the plan has
 * unsaved changes, since every change moves the room to a new version.
 */
export function AdminRoomPage() {
  const { id = "" } = useParams();
  const queryClient = useQueryClient();
  const { message, modal } = AntApp.useApp();
  const mine = useMyPermissions();
  const allowed = mine.hasAny(ROOM_READERS);
  // Each part of a room has its own permission (REQ-X-07); the page offers only what works.
  const canEdit = mine.has(Permission.M1_ROOM_MANAGE);
  const canLayout = mine.has(Permission.M1_LAYOUT_MANAGE);
  const canScreen = mine.has(Permission.M1_SCREEN_MANAGE);
  const [dirty, setDirty] = useState(false);
  const [editing, setEditing] = useState(false);
  const [screenOpen, setScreenOpen] = useState(false);

  const detail = useQuery({
    queryKey: adminKeys.room(id),
    queryFn: () => fetchAdminRoom(id),
    enabled: allowed,
  });
  const rooms = useQuery({ queryKey: adminKeys.rooms, queryFn: fetchAdminRooms, enabled: editing });
  const settings = useQuery({ queryKey: ["m1", "settings"], queryFn: fetchSettings });
  const timeZone = parseFormSettings(settings.data ?? []).timezone;

  const applied = useCallback(
    (change: AdminRoomChange) => {
      queryClient.setQueryData(adminKeys.room(id), change.detail);
      // The managers' list and every student view of rooms and seats may have changed.
      void queryClient.invalidateQueries({ queryKey: adminKeys.rooms, exact: true });
      void queryClient.invalidateQueries({ queryKey: ["m1", "rooms"] });
      void queryClient.invalidateQueries({ queryKey: ["m1", "room-seats"] });
    },
    [queryClient, id],
  );
  const failed = (error: unknown, fallback: string) => {
    message.error(describeAdminError(error, fallback));
    if (isStale(error)) void detail.refetch();
  };

  const update = useMutation({
    mutationFn: (values: RoomFormValues) =>
      updateRoom(id, { ...toRoomInput(values), version: detail.data?.room.version ?? 0 }),
    onSuccess: (change) => {
      applied(change);
      setEditing(false);
      message.success(describeChange(change) ?? "已保存");
    },
    onError: (error) => failed(error, "没有保存成功，请稍后再试"),
  });
  // New opening hours cancel the bookings they no longer cover (组长 2026-12-24): say how many first.
  const save = async (values: RoomFormValues) => {
    const room = detail.data?.room;
    if (!room || !hoursChanged(room, values)) {
      update.mutate(values);
      return;
    }
    try {
      const { cancels } = await fetchHoursImpact(id, {
        openFrom: values.openFrom,
        openTo: values.openTo,
      });
      if (cancels === 0) {
        update.mutate(values);
        return;
      }
      modal.confirm({
        title: `改开放时间会取消 ${cancels} 条预约`,
        content: "这些预约不在新的开放时间内，会自动取消，学生会收到站内消息，不记违约。",
        okText: "保存并取消这些预约",
        okButtonProps: { danger: true },
        cancelText: "再想想",
        onOk: () => update.mutate(values),
      });
    } catch (error: unknown) {
      failed(error, "没有查到会影响哪些预约，请稍后再试");
    }
  };
  const status = useMutation({
    mutationFn: (retire: boolean) => {
      const version = detail.data?.room.version ?? 0;
      return retire ? retireRoom(id, version) : restoreRoom(id, version);
    },
    onSuccess: (change) => {
      applied(change);
      message.success(
        change.detail.room.isActive
          ? "已恢复，学生马上能看到"
          : (describeChange(change) ?? "已注销，学生看不到这间自习室了"),
      );
    },
    onError: (error) => failed(error, "没有改成功，请稍后再试"),
  });

  const room = detail.data?.room;
  const missing = detail.error instanceof ApiClientError && detail.error.status === 404;
  const hold = (node: ReactElement) => (dirty ? <Tooltip title={HOLD}>{node}</Tooltip> : node);
  const booked = detail.data?.booked ?? 0;

  return (
    <AdminFrame
      title={room ? room.name : "自习室"}
      need={ROOM_READERS}
      lede={
        room
          ? `${room.code} · ${room.building} ${room.floor} 层 · ${room.openFrom}–${room.openTo} 开放 · ${room.departmentId ? `${room.departmentId} 院系专用` : "全校开放"}`
          : undefined
      }
      actions={
        room ? (
          <div className="admin-head-actions">
            {canEdit
              ? hold(
                  <Button disabled={dirty} onClick={() => setEditing(true)}>
                    修改信息
                  </Button>,
                )
              : null}
            {canScreen ? <Button onClick={() => setScreenOpen(true)}>签到屏幕</Button> : null}
            {!canEdit
              ? null
              : room.isActive
                ? hold(
                    <Popconfirm
                      title="注销这间自习室？"
                      description={
                        booked > 0
                          ? `学生会看不到它。还没结束的 ${booked} 条预约（包括正在进行的）会自动取消，学生会收到站内消息，不记违约。`
                          : "学生会看不到它，以后可以恢复。"
                      }
                      okText="注销"
                      okButtonProps={{ danger: true }}
                      cancelText="不注销"
                      disabled={dirty}
                      onConfirm={() => status.mutate(true)}
                    >
                      <Button danger disabled={dirty} loading={status.isPending}>
                        注销
                      </Button>
                    </Popconfirm>,
                  )
                : hold(
                    <Button
                      disabled={dirty}
                      loading={status.isPending}
                      onClick={() => status.mutate(false)}
                    >
                      恢复
                    </Button>,
                  )}
          </div>
        ) : null
      }
    >
      <p className="m1-head__crumb">
        <Link to="/m1/admin/rooms">← 全部自习室</Link>
      </p>
      {detail.isPending && allowed ? <p className="state">正在加载自习室…</p> : null}
      {missing ? <p className="state">没有这间自习室。</p> : null}
      {detail.isError && !missing ? (
        <LoadError what="自习室" error={detail.error} onRetry={() => detail.refetch()} />
      ) : null}
      {room && !room.isActive ? (
        <p className="state admin-retired" role="status">
          这间自习室已注销，学生看不到也约不了。点"恢复"后马上能约。
        </p>
      ) : null}
      {detail.data && room ? (
        <>
          {canLayout ? (
            <LayoutEditor
              key={room.version}
              detail={detail.data}
              onSaved={applied}
              onDirtyChange={setDirty}
              onReload={() => void detail.refetch()}
            />
          ) : (
            <p className="state">
              这间自习室有 {detail.data.seats.length} 个座位。编辑平面图需要"编辑平面图"的权限。
            </p>
          )}
          <Modal
            open={editing}
            title="修改信息"
            footer={null}
            onCancel={() => setEditing(false)}
            destroyOnHidden
            width={640}
          >
            <RoomForm
              initial={toFormValues(room)}
              submitText="保存"
              pending={update.isPending}
              buildings={suggestions((rooms.data ?? []).map((r) => r.building))}
              departments={suggestions((rooms.data ?? []).map((r) => r.departmentId))}
              onSubmit={(values) => void save(values)}
              onCancel={() => setEditing(false)}
            />
          </Modal>
          <ScreenDialog
            room={room}
            open={screenOpen}
            timeZone={timeZone}
            onClose={() => setScreenOpen(false)}
            onIssued={() => {
              void detail.refetch();
              void queryClient.invalidateQueries({ queryKey: adminKeys.rooms, exact: true });
            }}
          />
        </>
      ) : null}
    </AdminFrame>
  );
}
