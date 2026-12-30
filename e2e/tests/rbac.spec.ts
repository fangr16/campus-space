import { expect, type Page, test } from "@playwright/test";

/*
 * RBAC across modules (REQ-X-07, TASK-087): a role an administrator creates with one M2
 * permission lets its holder approve whole-room bookings at once, with no new sign-in, and
 * losing the role takes that away at once. No service looks at role names.
 */

const PASSWORD = process.env.SEED_DEMO_PASSWORD || "Campus@2026";
const API = process.env.E2E_API_URL ?? "http://localhost:5180";
const ROLE = "e2e_dorm_approver";

async function tokenOf(page: Page, username: string): Promise<string> {
  const res = await page.request.post(`${API}/api/platform/auth/login`, {
    data: { username, password: PASSWORD },
  });
  expect(res.ok()).toBe(true);
  return ((await res.json()) as { data: { accessToken: string } }).data.accessToken;
}

const auth = (token: string) => ({ authorization: `Bearer ${token}` });

test("a created role with only 审批整教室申请 approves at once, and stops at once (REQ-X-07)", async ({
  page,
}) => {
  const admin = await tokenOf(page, "admin");
  const student = await tokenOf(page, "student");
  const users = await page.request.get(`${API}/api/platform/users?q=student`, {
    headers: auth(admin),
  });
  const studentId = (
    (await users.json()) as { data: { id: string; username: string }[] }
  ).data.find((u) => u.username === "student")?.id;
  expect(studentId).toBeTruthy();
  const setRoles = (roles: string[]) =>
    page.request.put(`${API}/api/platform/users/${studentId}/roles`, {
      headers: auth(admin),
      data: { roles },
    });
  const pending = () =>
    page.request.get(`${API}/api/m2/bookings/pending-approvals`, { headers: auth(student) });

  await page.request.delete(`${API}/api/platform/roles/${ROLE}`, { headers: auth(admin) });
  try {
    expect((await pending()).status()).toBe(403);

    const created = await page.request.post(`${API}/api/platform/roles`, {
      headers: auth(admin),
      data: {
        code: ROLE,
        name: "宿管审批员",
        description: null,
        permissions: ["m2.booking.approve"],
      },
    });
    expect(created.status()).toBe(201);
    expect((await setRoles(["student", ROLE])).ok()).toBe(true);

    // Same token as before: M2 asks platform and lets the approval queue open.
    expect((await pending()).status()).toBe(200);
    const mine = await page.request.get(`${API}/api/platform/me/permissions`, {
      headers: auth(student),
    });
    expect(((await mine.json()) as { data: { permissions: string[] } }).data.permissions).toContain(
      "m2.booking.approve",
    );

    expect((await setRoles(["student"])).ok()).toBe(true);
    expect((await pending()).status()).toBe(403);
  } finally {
    await setRoles(["student"]);
    await page.request.delete(`${API}/api/platform/roles/${ROLE}`, { headers: auth(admin) });
  }
});
