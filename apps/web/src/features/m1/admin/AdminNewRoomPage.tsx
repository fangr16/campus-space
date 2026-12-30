import { Permission } from "@campus/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { App as AntApp } from "antd";
import { useNavigate } from "react-router";
import { useMyPermissions } from "../../../lib/useMyPermissions";
import { AdminFrame } from "./AdminFrame";
import { describeAdminError, NEW_ROOM, suggestions, toRoomInput } from "./admin.model";
import { adminKeys, createRoom, fetchAdminRooms } from "./admin-api";
import { RoomForm } from "./RoomForm";

/** Registers a room (REQ-M1-02); seats and outlets are placed on its page right after. */
export function AdminNewRoomPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { message } = AntApp.useApp();
  const allowed = useMyPermissions().has(Permission.M1_ROOM_MANAGE);
  const rooms = useQuery({ queryKey: adminKeys.rooms, queryFn: fetchAdminRooms, enabled: allowed });
  const create = useMutation({
    mutationFn: createRoom,
    onSuccess: async (change) => {
      queryClient.setQueryData(adminKeys.room(change.detail.room.id), change.detail);
      await queryClient.invalidateQueries({ queryKey: adminKeys.rooms, exact: true });
      message.success(`${change.detail.room.name}已新建，接着摆座位和插座吧`);
      navigate(`/m1/admin/rooms/${change.detail.room.id}`);
    },
    onError: (error) => message.error(describeAdminError(error, "新建失败，请稍后再试")),
  });

  return (
    <AdminFrame
      title="新建自习室"
      need={Permission.M1_ROOM_MANAGE}
      lede="先填基本信息，保存后再在平面图上摆座位和插座。学生要等有了座位才能约。"
    >
      <section className="m1-card admin-card">
        <RoomForm
          initial={NEW_ROOM}
          submitText="新建自习室"
          pending={create.isPending}
          buildings={suggestions((rooms.data ?? []).map((r) => r.building))}
          departments={suggestions((rooms.data ?? []).map((r) => r.departmentId))}
          onSubmit={(values) => create.mutate(toRoomInput(values))}
          onCancel={() => navigate("/m1/admin/rooms")}
        />
      </section>
    </AdminFrame>
  );
}
