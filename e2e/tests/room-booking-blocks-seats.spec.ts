import { type APIRequestContext, expect, test } from "@playwright/test";

/**
 * REQ-X-02 across real services (TASK-084): a whole-room booking approved in M2 takes every seat
 * of the room offline in M1 for its window; cancelling it brings them back. It talks to the APIs
 * only, through the same /api gateway the web app uses, and never drives M2's pages, so M2 can
 * change them freely. The room is LIB-402 tomorrow 14:00–16:00 Shanghai, a window no other test
 * uses.
 */
const API = process.env.E2E_API_URL ?? "http://localhost:5180";
const PASSWORD = process.env.SEED_DEMO_PASSWORD || "Campus@2026";
const ROOM_CODE = "LIB-402";

interface Session {
  token: string;
}

interface Booking {
  id: string;
  roomId: string;
  from: string;
  status: string;
}

/** Bookings still holding their window in M2. */
const OPEN = ["PENDING", "APPROVED"];

async function login(api: APIRequestContext, username: string): Promise<Session> {
  const res = await api.post(`${API}/api/platform/auth/login`, {
    data: { username, password: PASSWORD },
  });
  expect(res.ok()).toBe(true);
  return { token: ((await res.json()) as { data: { accessToken: string } }).data.accessToken };
}

const auth = (session: Session) => ({ authorization: `Bearer ${session.token}` });

/** Tomorrow 14:00–16:00 Shanghai (06:00Z–08:00Z), inside every seeded room's opening hours. */
function tomorrowAfternoon(): { from: string; to: string } {
  const from = new Date();
  from.setUTCDate(from.getUTCDate() + 1);
  from.setUTCHours(6, 0, 0, 0);
  return { from: from.toISOString(), to: new Date(from.getTime() + 2 * 3_600_000).toISOString() };
}

async function seatStates(api: APIRequestContext, viewer: Session, roomId: string) {
  const res = await api.get(`${API}/api/m1/rooms/${roomId}/seats`, {
    headers: auth(viewer),
    params: tomorrowAfternoon(),
  });
  expect(res.ok()).toBe(true);
  const body = (await res.json()) as {
    data: { seats: { availability: { state: string; source?: string } }[] };
  };
  return body.data.seats.map((s) => s.availability);
}

test("a whole-room booking approved in M2 takes the room's seats offline in M1 until it is cancelled", async ({
  request: api,
}) => {
  const student = await login(api, "student");
  const applicant = await login(api, "manager");
  const approver = await login(api, "admin");
  const window = tomorrowAfternoon();

  const rooms = await api.get(`${API}/api/m1/rooms?keyword=${ROOM_CODE}`, {
    headers: auth(student),
  });
  const room = ((await rooms.json()) as { data: { id: string; code: string }[] }).data.find(
    (r) => r.code === ROOM_CODE,
  );
  expect(room, `seeded room ${ROOM_CODE}`).toBeDefined();
  const roomId = room?.id ?? "";

  // A booking left over from an interrupted run would overlap the new one.
  const mine = await api.get(`${API}/api/m2/bookings/mine`, { headers: auth(applicant) });
  const earlier = ((await mine.json()) as { data: Booking[] }).data.filter(
    (b) => b.roomId === roomId && b.from === window.from && OPEN.includes(b.status),
  );
  for (const b of earlier) {
    await api.post(`${API}/api/m2/bookings/${b.id}/cancel`, { headers: auth(applicant) });
  }
  expect((await seatStates(api, student, roomId)).every((s) => s.state !== "BLOCKED")).toBe(true);

  const submitted = await api.post(`${API}/api/m2/bookings`, {
    headers: auth(applicant),
    data: { roomId, purpose: "e2e：整间借用联调", attendees: 2, ...window },
  });
  expect(submitted.ok(), await submitted.text()).toBe(true);
  const bookingId = ((await submitted.json()) as { data: { id: string } }).data.id;
  // Submitted but not approved: nothing changes in M1 yet.
  expect((await seatStates(api, student, roomId)).every((s) => s.state !== "BLOCKED")).toBe(true);

  const approved = await api.post(`${API}/api/m2/bookings/${bookingId}/decisions`, {
    headers: auth(approver),
    data: { decision: "APPROVED", comment: "e2e" },
  });
  expect(approved.ok(), await approved.text()).toBe(true);

  const during = await seatStates(api, student, roomId);
  expect(during.length).toBeGreaterThan(0);
  for (const seat of during) {
    expect(seat).toMatchObject({ state: "BLOCKED", source: "M2_ROOM_BOOKING" });
  }

  const cancelled = await api.post(`${API}/api/m2/bookings/${bookingId}/cancel`, {
    headers: auth(applicant),
  });
  expect(cancelled.ok(), await cancelled.text()).toBe(true);
  expect((await seatStates(api, student, roomId)).every((s) => s.state !== "BLOCKED")).toBe(true);
});
