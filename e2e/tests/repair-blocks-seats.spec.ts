import { type APIRequestContext, expect, test } from "@playwright/test";

/**
 * REQ-X-01 across real services: M3 starts a repair, M1 takes the whole room offline over HTTP;
 * acceptance brings it back. This is live demo 5 ("module A calls module B, state is written
 * back"). It talks to the APIs only, through the same /api gateway the web app uses.
 */
const API = process.env.E2E_API_URL ?? "http://localhost:5180";
const PASSWORD = process.env.SEED_DEMO_PASSWORD || "Campus@2026";
const ROOM_CODE = "LIB-402";

interface Session {
  token: string;
  userId: string;
}

async function login(api: APIRequestContext, username: string): Promise<Session> {
  const res = await api.post(`${API}/api/platform/auth/login`, {
    data: { username, password: PASSWORD },
  });
  expect(res.ok()).toBe(true);
  const body = (await res.json()) as { data: { accessToken: string; user: { sub: string } } };
  return { token: body.data.accessToken, userId: body.data.user.sub };
}

const auth = (session: Session) => ({ authorization: `Bearer ${session.token}` });

/** Tomorrow 10:00–11:00 Shanghai, inside every seeded room's opening hours. */
function tomorrowMorning(): { from: string; to: string } {
  const from = new Date();
  from.setUTCDate(from.getUTCDate() + 1);
  from.setUTCHours(2, 0, 0, 0);
  return { from: from.toISOString(), to: new Date(from.getTime() + 3_600_000).toISOString() };
}

async function seatStates(api: APIRequestContext, viewer: Session, roomId: string) {
  const res = await api.get(`${API}/api/m1/rooms/${roomId}/seats`, {
    headers: auth(viewer),
    params: tomorrowMorning(),
  });
  expect(res.ok()).toBe(true);
  const body = (await res.json()) as {
    data: { seats: { availability: { state: string; source?: string; refId?: string } }[] };
  };
  return body.data.seats.map((s) => s.availability);
}

test("a repair in M3 takes every seat of the room offline in M1 until it is accepted", async ({
  request: api,
}) => {
  const student = await login(api, "student");
  const maintainer = await login(api, "maintainer");

  const rooms = await api.get(`${API}/api/m1/rooms?keyword=${ROOM_CODE}`, {
    headers: auth(student),
  });
  const room = ((await rooms.json()) as { data: { id: string; code: string }[] }).data.find(
    (r) => r.code === ROOM_CODE,
  );
  expect(room, `seeded room ${ROOM_CODE}`).toBeDefined();
  const roomId = room?.id ?? "";

  const reported = await api.post(`${API}/api/m3/tickets`, {
    headers: auth(student),
    data: { roomId, category: "照明", description: "e2e：灯管闪烁" },
  });
  expect(reported.ok()).toBe(true);
  const ticketId = ((await reported.json()) as { data: { id: string } }).data.id;

  const dispatched = await api.post(`${API}/api/m3/tickets/${ticketId}/dispatch`, {
    headers: auth(maintainer),
    data: {
      assigneeId: maintainer.userId,
      priority: "NORMAL",
      slaDueAt: new Date(Date.now() + 86_400_000).toISOString(),
    },
  });
  expect(dispatched.ok()).toBe(true);
  expect((await seatStates(api, student, roomId)).every((s) => s.state !== "BLOCKED")).toBe(true);

  const started = await api.post(`${API}/api/m3/tickets/${ticketId}/start`, {
    headers: auth(maintainer),
  });
  expect(started.ok()).toBe(true);

  const during = await seatStates(api, student, roomId);
  expect(during.length).toBeGreaterThan(0);
  for (const seat of during) {
    // Students see that it is a repair, not the ticket id (the database keeps it: seat-status.int-spec.ts).
    expect(seat).toMatchObject({ state: "BLOCKED", source: "M3_REPAIR" });
    expect(seat.refId).toBeUndefined();
  }

  const completed = await api.post(`${API}/api/m3/tickets/${ticketId}/complete`, {
    headers: auth(maintainer),
  });
  expect(completed.ok()).toBe(true);
  const accepted = await api.post(`${API}/api/m3/tickets/${ticketId}/accept`, {
    headers: auth(student),
    data: { rating: 5 },
  });
  expect(accepted.ok()).toBe(true);

  const after = await seatStates(api, student, roomId);
  expect(after.every((s) => s.state !== "BLOCKED")).toBe(true);
});
