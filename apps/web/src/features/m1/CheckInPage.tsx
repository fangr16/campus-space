import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert, App as AntApp, Button, Input } from "antd";
import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { checkIn, fetchMyReservations, fetchSettings } from "./api";
import { LoadError } from "./LoadError";
import { M1Page } from "./M1Page";
import { checkInTarget } from "./my-reservations.model";
import { describeError, formatWindow, parseFormSettings } from "./reservation.model";
import { useNow } from "./useNow";

/**
 * Where the QR code on the classroom screen leads (REQ-M1-05): the caller's reservation in that
 * room that is open for check-in, with the code already filled in, and one button.
 */
export function CheckInPage() {
  const { roomId = "", code: scanned = "" } = useParams();
  const { message } = AntApp.useApp();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const now = useNow();
  const [code, setCode] = useState(scanned);
  const reservations = useQuery({
    queryKey: ["m1", "reservations", "me"],
    queryFn: () => fetchMyReservations(),
    // A page left open picks up check-ins, cancellations and no-shows when the student returns.
    refetchOnWindowFocus: true,
  });
  const settings = useQuery({ queryKey: ["m1", "settings"], queryFn: fetchSettings });
  const timezone = parseFormSettings(settings.data ?? []).timezone;
  const target = reservations.data ? checkInTarget(reservations.data, roomId, now) : undefined;

  const submit = useMutation({
    mutationFn: (id: string) => checkIn(id, code.trim()),
    onSuccess: (dto) => {
      message.success(`${dto.roomName} ${dto.seatCode} 号座已签到`);
      queryClient.invalidateQueries({ queryKey: ["m1"] });
      navigate("/m1/reservations", { replace: true });
    },
  });
  const error = submit.error ? describeError(submit.error, "签到失败，请稍后再试") : null;

  return (
    <M1Page labelledBy="check-in-title" className="check-in-page">
      <header className="m1-head">
        <div>
          <p className="m1-head__crumb">
            <Link to="/m1/reservations">我的预约</Link> › 签到
          </p>
          <h1 id="check-in-title" className="m1-head__title">
            签到
          </h1>
          <p className="m1-head__lede">预约开始前 15 分钟到开始后 15 分钟内都可以签到。</p>
        </div>
      </header>

      {reservations.isPending ? <p className="state">正在查找你的预约…</p> : null}
      {reservations.isError ? (
        <LoadError
          what="你的预约"
          error={reservations.error}
          onRetry={() => reservations.refetch()}
        />
      ) : null}
      {reservations.data && !target ? (
        <p className="state" data-testid="no-check-in">
          这间自习室现在没有你可以签到的预约。签到时间是预约开始前 15 分钟到开始后 15 分钟；
          如果已经签过，可以在 <Link to="/m1/reservations">我的预约</Link> 里查看。
        </p>
      ) : null}
      {target ? (
        <section className="check-in-card m1-card" aria-label="要签到的预约">
          <span className="reservation-card__seat">{target.seatCode}</span>
          <div className="check-in-card__body">
            <strong>{formatWindow(target.from, target.to, timezone)}</strong>
            <span>
              {target.roomName}（{target.roomCode}）{target.seatCode} 号座
            </span>
            <div className="check-in-card__field">
              <span id="check-in-code-label">签到码</span>
              <Input
                value={code}
                onChange={(event) => setCode(event.target.value)}
                inputMode="numeric"
                maxLength={6}
                aria-labelledby="check-in-code-label"
              />
            </div>
            {error ? <Alert type="error" showIcon title={error} role="alert" /> : null}
            <Button
              type="primary"
              size="large"
              loading={submit.isPending}
              disabled={!/^\d{6}$/.test(code.trim())}
              onClick={() => submit.mutate(target.id)}
            >
              签到
            </Button>
          </div>
        </section>
      ) : null}
    </M1Page>
  );
}
