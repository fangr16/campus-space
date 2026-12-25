import type { ReservationDto } from "@campus/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Alert, App as AntApp, Button, Input, Popconfirm, Tag } from "antd";
import { useState } from "react";
import { Link } from "react-router";
import { checkIn } from "./api";
import { cancelPrompt, checkInState, describeStart, formatClock } from "./my-reservations.model";
import { describeError, formatWindow } from "./reservation.model";

interface UpcomingCardProps {
  reservation: ReservationDto;
  now: Date;
  timeZone: string;
  cancelling: boolean;
  onCancel: () => void;
}

/**
 * One coming-up reservation in "我的预约": cancel until its check-in closes unless checked in
 * (REQ-M1-04), and check in with the classroom code from 15 minutes before to 15 minutes after
 * the start (REQ-M1-05).
 */
export function UpcomingCard({
  reservation: r,
  now,
  timeZone,
  cancelling,
  onCancel,
}: UpcomingCardProps) {
  const { message } = AntApp.useApp();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState("");
  const state = checkInState(r, now);
  const cancel = cancelPrompt(r, now);
  const submit = useMutation({
    mutationFn: () => checkIn(r.id, code.trim()),
    onSuccess: (dto) => {
      message.success(`${dto.roomName} ${dto.seatCode} 号座已签到`);
      setOpen(false);
      setCode("");
      queryClient.invalidateQueries({ queryKey: ["m1"] });
    },
  });
  const error = submit.error ? describeError(submit.error, "签到失败，请稍后再试") : null;

  return (
    <li
      className="reservation-card"
      data-testid={`upcoming-${r.seatCode}`}
      data-check-in={state ?? undefined}
    >
      <span className="reservation-card__seat">{r.seatCode}</span>
      <span className="reservation-card__body">
        <strong>{formatWindow(r.from, r.to, timeZone)}</strong>
        <Link to={`/m1/rooms/${r.roomId}`}>
          {r.roomName}（{r.roomCode}）
        </Link>
        <small>{describeStart(r.from, r.to, now)}</small>
      </span>
      <span className="reservation-card__actions">
        {state === "done" && r.checkedInAt ? (
          <Tag color="green">已签到 {formatClock(r.checkedInAt, timeZone)}</Tag>
        ) : null}
        {state === "closed" ? <Tag color="orange">未签到</Tag> : null}
        {state === "open" && !open ? (
          <Button
            type="primary"
            onClick={() => setOpen(true)}
            data-testid={`check-in-${r.seatCode}`}
          >
            签到
          </Button>
        ) : null}
        {cancel.blocked === null ? (
          <Popconfirm
            title="取消这条预约？"
            description={cancel.warning}
            okText="取消预约"
            cancelText="不取消"
            okButtonProps={{ danger: true }}
            onConfirm={onCancel}
          >
            <Button danger loading={cancelling} data-testid={`cancel-${r.seatCode}`}>
              取消预约
            </Button>
          </Popconfirm>
        ) : null}
      </span>
      {open ? (
        <form
          className="reservation-card__check-in"
          onSubmit={(event) => {
            event.preventDefault();
            submit.mutate();
          }}
        >
          <Input
            value={code}
            onChange={(event) => setCode(event.target.value)}
            inputMode="numeric"
            maxLength={6}
            placeholder="教室屏幕上的 6 位签到码"
            aria-label="签到码"
            autoFocus
          />
          <Button
            type="primary"
            htmlType="submit"
            loading={submit.isPending}
            disabled={!/^\d{6}$/.test(code.trim())}
          >
            确认签到
          </Button>
          <Button type="text" onClick={() => setOpen(false)}>
            收起
          </Button>
          {error ? (
            <Alert
              className="reservation-card__error"
              type="error"
              showIcon
              title={error}
              role="alert"
            />
          ) : null}
        </form>
      ) : null}
    </li>
  );
}
