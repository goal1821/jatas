import { expect, test } from "@playwright/test";

function hongKongToday() {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Hong_Kong",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const value = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${value("year")}-${value("month")}-${value("day")}`;
}

test("create an application, record progress, and verify dashboard", async ({
  page,
}) => {
  const label = `E2E ${Date.now()}`;
  const response = await page.request.post("/api/v1/candidates", {
    data: { full_name: label, email: `e2e-${Date.now()}@example.com` },
  });
  expect(response.status()).toBe(201);
  const candidate = await response.json();
  const company = await (
    await page.request.post("/api/v1/companies", { data: { name: label } })
  ).json();
  const job = await (
    await page.request.post("/api/v1/jobs", {
      data: {
        company_id: company.id,
        title: label,
        employment_type: "FullTime",
      },
    })
  ).json();
  let applicationId: string | undefined;
  try {
    const currentDate = hongKongToday();
    await page.goto(
      `/dashboard?candidate_id=${candidate.id}&created_from=2999-12-31&created_to=2999-12-31`,
    );
    const createdFrom = page.getByLabel("Application created date — from", { exact: true });
    await expect(createdFrom).toHaveAttribute("max", currentDate);
    await expect(createdFrom).toHaveValue(currentDate);
    await createdFrom.fill("2999-12-31");
    await expect(createdFrom).toHaveValue(currentDate);

    await page.getByRole("link", { name: "My profile", exact: true }).click();
    await expect(page.getByRole("heading", { name: label, exact: true })).toBeVisible();
    await expect(page.getByLabel("Current candidate", { exact: true })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Candidates", exact: true })).toHaveCount(0);
    await page.getByRole("link", { name: "Applications", exact: true }).click();
    await page.getByRole("button", { name: "Board", exact: true }).click();
    await expect(page.locator(".kanban-wrap")).toBeVisible();
    await expect(page.locator(".kanban-column")).toHaveCount(7);
    await page.getByRole("button", { name: "Table", exact: true }).click();
    await page
      .getByRole("button", { name: "New application", exact: true })
      .click();
    await page.getByLabel("Search Job listing", { exact: true }).fill(label);
    await page
      .getByRole("option", { name: `${label} · ${label}` })
      .waitFor({ state: "attached" });
    await page.getByLabel("Job listing", { exact: true }).selectOption(job.id);
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page).toHaveURL(/applications\/\d+/);
    applicationId = new URL(page.url()).pathname.split("/").pop();
    await page.getByLabel("Next status").selectOption("Applied");
    await page
      .getByRole("button", { name: "Update status", exact: true })
      .click();
    await expect(page.getByLabel("Next status")).toContainText("Screening");
    await page
      .getByRole("button", { name: "Add interview", exact: true })
      .click();
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(
      page.getByText("Round 1 · Video", { exact: true }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Record offer", exact: true })
      .click();
    await page.getByLabel("Salary amount", { exact: true }).fill("25000.00");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(
      page.getByRole("button", { name: "Edit offer", exact: true }),
    ).toBeVisible();
    await page.getByRole("link", { name: "Overview", exact: true }).click();
    await expect(page.locator(".metrics .metric-value").filter({ hasText: "100.0%" })).toHaveCount(3);
    await expect(
      page.getByRole("heading", { name: "Current pipeline" }),
    ).toBeVisible();
  } finally {
    if (applicationId) {
      const current = await (
        await page.request.get(`/api/v1/applications/${applicationId}`)
      ).json();
      await page.request.delete(
        `/api/v1/applications/${applicationId}?expected_version=${current.version}`,
      );
    }
    await page.request.delete(`/api/v1/jobs/${job.id}?expected_version=1`);
    await page.request.delete(
      `/api/v1/companies/${company.id}?expected_version=1`,
    );
    await page.request.delete(
      `/api/v1/candidates/${candidate.id}?expected_version=1`,
    );
  }
});
