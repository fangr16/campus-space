import type { SeatDto } from "@campus/contracts";
import { Alert, Button, Popconfirm } from "antd";
import { useEffect, useRef } from "react";
import { CANCEL_WARNING, type CancelPrompt } from "./my-reservations.model";
import { describeAvailability, seatState } from "./seat-map.model";

interface SelectionCardProps {
  seat: SeatDto;
  timeZone: string;
  /** "11/06 10:00 起"; with a chosen duration `endLabel` is "11/06 10:00–12:00". */
  startLabel: string;
  endLabel: string | null;
  /** Durations (in slots) this seat allows from the start; empty means it cannot be booked. */
  allowedSlots: ReadonlyArray<number>;
  slots: number | undefined;
  onSlotsChange: (slots: number) => void;
  slotsLabel: (slots: number) => string;
  pending: boolean;
  error: string | null;
  onReserve: () => void;
  onCancelReservation: () => void;
  /** For the caller's own seat: whether cancelling is still possible, and its warning. */
  cancel?: CancelPrompt;
  /** The student already holds another seat in this period, so this one cannot be booked. */
  holdsAnother?: boolean;
  onClose: () => void;
}

/**
 * The chosen seat beside the plan (REQ-M1-11), in design B (REQ-M1-13): the seat, how long it
 * stays free, the durations it allows as buttons, and one action. A free seat offers
 * "确认预约"; the caller's own seat offers "取消预约". On phones the card docks to the bottom.
 */
export function SelectionCard({
  seat,
  timeZone,
  startLabel,
  endLabel,
  allowedSlots,
  slots,
  onSlotsChange,
  slotsLabel,
  pending,
  error,
  onReserve,
  onCancelReservation,
  cancel = { blocked: null, warning: CANCEL_WARNING },
  holdsAnother = false,
  onClose,
}: SelectionCardProps) {
  const mine = seatState(seat) === "MINE";
  // On phones the card docks over the bottom of the page; publish its height so the layout can
  // leave exactly that much room under the plan (m1.css, --m1-sheet-height).
  const card = useRef<HTMLElement>(null);
  useEffect(() => {
    const element = card.current;
    const host = element?.parentElement;
    if (!element || !host || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() =>
      host.style.setProperty("--m1-sheet-height", `${element.offsetHeight}px`),
    );
    observer.observe(element);
    return () => {
      observer.disconnect();
      host.style.removeProperty("--m1-sheet-height");
    };
  }, []);
  return (
    <aside
      ref={card}
      className="selection-card"
      aria-label="已选座位"
      data-testid="selection-card"
      data-mine={mine}
    >
      <header className="selection-card__head">
        <span className="selection-card__seat" aria-hidden="true">
          {seat.code}
        </span>
        <span className="selection-card__title">
          <b>{seat.code} 号座</b>
          <small>
            {seat.hasPowerOutlet ? "靠近插座 · " : ""}
            {describeAvailability(seat, timeZone)}
          </small>
        </span>
        <Button type="text" size="small" onClick={onClose} aria-label="取消选择">
          ✕
        </Button>
      </header>

      {holdsAnother && !mine ? (
        <p className="selection-card__note" role="status" data-testid="holds-another">
          这个时段你已经约了别的座位，一人一时段只能约一个；要换座位，先取消原来的。
        </p>
      ) : null}
      {mine ? (
        <p className="selection-card__note">这是你预约的座位（{startLabel}）。</p>
      ) : allowedSlots.length === 0 ? (
        <p className="selection-card__note">这个座位从所选时间起已经没有完整的时段可约。</p>
      ) : (
        <div>
          <p className="selection-card__label">想坐多久？</p>
          <fieldset className="selection-card__durations" aria-label="时长">
            {allowedSlots.map((n) => (
              <button
                key={n}
                type="button"
                aria-pressed={n === slots}
                onClick={() => onSlotsChange(n)}
              >
                {slotsLabel(n)}
              </button>
            ))}
          </fieldset>
        </div>
      )}

      {error ? <Alert type="error" showIcon title={error} role="alert" /> : null}

      {mine && cancel.blocked ? (
        <p className="selection-card__note" data-testid="cancel-blocked">
          {cancel.blocked}
        </p>
      ) : mine ? (
        <Popconfirm
          title="取消这条预约？"
          description={cancel.warning}
          okText="取消预约"
          cancelText="不取消"
          okButtonProps={{ danger: true }}
          onConfirm={onCancelReservation}
        >
          <Button danger block size="large" loading={pending}>
            取消预约
          </Button>
        </Popconfirm>
      ) : (
        <Button
          type="primary"
          block
          size="large"
          loading={pending}
          disabled={slots === undefined || holdsAnother}
          onClick={onReserve}
        >
          确认预约{endLabel ? ` ${endLabel}` : ""}
        </Button>
      )}
    </aside>
  );
}
