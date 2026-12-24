import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router";
import { fetchNextSlot } from "./api";
import { describeRebook, readRebook, rebookOutcome, settleRebook } from "./rebook.model";
import type { ReservationFormSettings } from "./reservation.model";

/**
 * "再约" on the seat page (REQ-M1-07). `?rebook=<seatId>&minutes=<n>` asks the server for the
 * seat's earliest window of that length; the start moves there and `onFound` selects the seat
 * with that many slots. The request then leaves the URL, so neither a reload nor the next
 * booking repeats it, and the returned note says what happened until `dismiss` is called.
 * `pending` stays true while the request is in the URL: other URL writers should wait for it.
 */
export function useRebook(
  settings: ReservationFormSettings,
  settingsSettled: boolean,
  onFound: (seatId: string, slots: number) => void,
): { pending: boolean; note: string | null; dismiss: () => void } {
  const [params, setParams] = useSearchParams();
  const request = readRebook(params);
  const key = request ? `${request.seatId}:${request.minutes}` : null;
  const handled = useRef<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const suggestion = useQuery({
    queryKey: ["m1", "next-slot", key],
    queryFn: () => fetchNextSlot(request?.seatId ?? "", request?.minutes ?? 0),
    // Waits for the settings (slot length, zone); if they fail, the defaults are used.
    enabled: request !== null && settingsSettled,
    retry: false,
    // A suggestion is only good once: never serve a cached one to a later visit.
    gcTime: 0,
  });
  const { status, data, error } = suggestion;

  useEffect(() => {
    const wanted = readRebook(params);
    if (!wanted || !key || status === "pending" || handled.current === key) return;
    handled.current = key;
    const outcome = rebookOutcome(wanted, { data, error }, settings);
    const window = outcome.kind === "found" ? outcome.window : null;
    // One update: two functional updates in a row would each start from the same params.
    setParams((prev) => settleRebook(prev, window), { replace: true });
    if (outcome.kind === "found") onFound(wanted.seatId, outcome.slots);
    setNote(describeRebook(outcome, settings));
  }, [params, key, status, data, error, settings, setParams, onFound]);

  return { pending: request !== null, note, dismiss: () => setNote(null) };
}
