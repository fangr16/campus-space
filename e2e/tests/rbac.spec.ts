import { type Browser, expect, type Page, test } from "@playwright/test";

/*
 * RBAC across modules (REQ-X-07, TASK-087): a role an administrator creates with one M2
 * permission lets its holder approve whole-room bookings at once, with no new sign-in, and
 * losing the role takes that away at once. No service looks at role names. Roles inherit
 * others' permissions, roles in conflict are never held together, and every change is
 * logged (TASK-088).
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

/** A separate browser signed in as `username` through the sign-in page. */
async function signedIn(browser: Browser, username: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto("/login");
  await page.getByLabel("用户名").fill(username);
  await page.getByLabel("密码").fill(PASSWORD);
  await page.getByRole("button", { name: /进\s*入/ }).click();
  await expect(page.locator(".wb-head__title")).toBeVisible();
  return page;
}

test("a role inherits another's permissions, conflicts are refused, the change log shows it (TASK-088)", async ({
  page,
  browser,
}) => {
  const READER = "e2e_reader";
  const AUDITOR = "e2e_auditor";
  const admin = await tokenOf(page, "admin");
  const student = await tokenOf(page, "student");
  const users = await page.request.get(`${API}/api/platform/users?q=student`, {
    headers: auth(admin),
  });
  const studentId = (
    (await users.json()) as { data: { id: string; username: string }[] }
  ).data.find((u) => u.username === "student")?.id;
  const setRoles = (roles: string[]) =>
    page.request.put(`${API}/api/platform/users/${studentId}/roles`, {
      headers: auth(admin),
      data: { roles },
    });
  const auditor = (patch: Record<string, unknown> = {}) => ({
    name: "审计员",
    description: null,
    permissions: ["platform.audit.read"],
    inherits: [READER],
    ...patch,
  });
  const cleanUp = async () => {
    await setRoles(["student"]);
    for (const code of [AUDITOR, READER]) {
      await page.request.delete(`${API}/api/platform/roles/${code}`, { headers: auth(admin) });
    }
  };

  await cleanUp();
  try {
    const reader = await page.request.post(`${API}/api/platform/roles`, {
      headers: auth(admin),
      data: {
        code: READER,
        name: "违约查看员",
        description: null,
        permissions: ["m1.violation.read"],
      },
    });
    expect(reader.status()).toBe(201);
    const made = await page.request.post(`${API}/api/platform/roles`, {
      headers: auth(admin),
      data: { code: AUDITOR, ...auditor() },
    });
    expect(made.status()).toBe(201);
    expect((await setRoles(["student", AUDITOR])).ok()).toBe(true);

    // The student holds what the auditor role was given and what it inherits, at once.
    const mine = await page.request.get(`${API}/api/platform/me/permissions`, {
      headers: auth(student),
    });
    expect(((await mine.json()) as { data: { permissions: string[] } }).data.permissions).toEqual(
      expect.arrayContaining(["platform.audit.read", "m1.violation.read"]),
    );
    const violations = await page.request.get(`${API}/api/m1/admin/violations`, {
      headers: auth(student),
    });
    expect(violations.status()).toBe(200);

    // Making the role conflict with 学生 is refused while the student holds both.
    const clash = await page.request.put(`${API}/api/platform/roles/${AUDITOR}`, {
      headers: auth(admin),
      data: auditor({ conflictsWith: ["student"] }),
    });
    expect(clash.status()).toBe(409);
    expect(
      ((await clash.json()) as { error: { details: { rule: string } } }).error.details.rule,
    ).toBe("roles-held-together");

    // The administrator's matrix marks the inherited permission as inherited.
    const adminPage = await signedIn(browser, "admin");
    await adminPage.goto("/m1/admin/roles");
    const cell = (permission: string) =>
      adminPage.locator(`td[data-role-code="${AUDITOR}"][data-permission="${permission}"]`);
    await expect(cell("m1.violation.read")).toHaveAttribute("data-inherited", "true");
    await expect(cell("platform.audit.read")).toHaveAttribute("data-inherited", "false");
    await expect(cell("platform.audit.read")).toHaveAttribute("data-on", "true");
    await expect(adminPage.locator(`th[data-role-code="${AUDITOR}"]`)).toContainText(
      "继承：违约查看员",
    );

    // The student, now an auditor, reads the change log from the sidebar.
    const studentPage = await signedIn(browser, "student");
    await studentPage.goto("/m1/admin/audit");
    await expect(studentPage.getByRole("heading", { name: "权限变更记录" })).toBeVisible();
    // The log is only ever added to and lists the newest first, so earlier runs sit below.
    await expect(
      studentPage
        .getByRole("row")
        .filter({ hasText: AUDITOR })
        .filter({ hasText: "新建角色" })
        .first(),
    ).toContainText("继承：违约查看员");
    await expect(studentPage.getByRole("link", { name: "权限变更记录" })).toBeVisible();
  } finally {
    await cleanUp();
  }
});
