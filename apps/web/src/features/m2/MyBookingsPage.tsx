import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { App as AntApp, Button, Popconfirm } from "antd";
import { useSession } from "../../lib/app-context";
import { useMyPermissions } from "../../lib/useMyPermissions";
import { cancelBooking, fetchMine } from "./api";
import { BookingHeading } from "./BookingsPage";
import { BookingTable, QueryState } from "./BookingTable";
import { bookingError, canCancel, canSubmit } from "./bookings.model";

export function MyBookingsPage() {
  const { message } = AntApp.useApp();
  const client = useQueryClient();
  const user = useSession()?.user;
  const userId = user?.sub;
  const mine = useMyPermissions();
  const allowed = canSubmit(mine.permissions);
  const query = useQuery({
    queryKey: ["m2", userId, "mine"],
    queryFn: fetchMine,
    enabled: allowed,
  });
  const cancel = useMutation({
    mutationFn: cancelBooking,
    onSuccess: () => {
      message.success("申请已撤销");
      void client.invalidateQueries({ queryKey: ["m2", userId] });
    },
    onError: (error) => {
      message.error(bookingError(error));
      void client.invalidateQueries({ queryKey: ["m2", userId] });
    },
  });
  if (mine.ready && !allowed)
    return (
      <section>
        <BookingHeading title="我的申请" />
        <p className="state" role="alert">
          当前账号无权查看整教室申请。
        </p>
      </section>
    );
  return (
    <section className="booking-page">
      <BookingHeading title="我的申请" />
      <div className="booking-panel">
        <h2>申请列表</h2>
        <QueryState
          pending={query.isPending}
          error={query.isError}
          empty={query.data?.length === 0}
          retry={() => void query.refetch()}
        >
          <BookingTable
            bookings={query.data ?? []}
            action={(booking) =>
              canCancel(booking.status) ? (
                <Popconfirm title="确定撤销此申请？" onConfirm={() => cancel.mutate(booking.id)}>
                  <Button size="small" danger disabled={cancel.isPending}>
                    撤销
                  </Button>
                </Popconfirm>
              ) : (
                "—"
              )
            }
          />
        </QueryState>
      </div>
    </section>
  );
}
