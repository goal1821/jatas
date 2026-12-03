import { expect, test } from "@playwright/test";

test("public demo supports new records, application progress and persistent insights", async ({
  page,
}) => {
  const base = process.env.PAGES_BASE_PATH || "/jatas";
  const label = `Public QA ${Date.now()}`;
  await page.goto(`${base}/`);
  await expect(
    page.getByRole("heading", { name: "Your search, at a glance", exact: true }),
  ).toBeVisible();
  await expect(page.getByText("Opening demo…", { exact: true })).toHaveCount(0);
  await expect(page.locator(".metrics .metric-value")).toHaveCount(4);
  const notes = await page.locator(".metrics .metric-note").allTextContents();
  const number = (value: string) => Number(value.match(/[\d.]+/)?.[0] || 0);
  const baseline = {
    total: number(await page.locator(".metrics .metric-value").first().innerText()),
    submitted: number(notes[0]),
    interviewed: number(notes[1]),
    offered: number(notes[2]),
    both: number(notes[3]),
  };
  const activeCandidateId = new URL(
    (await page.getByRole("link", { name: "Open my profile" }).getAttribute("href"))!,
    page.url(),
  ).searchParams.get("candidate_id");
  await expect(page.getByLabel("Current candidate", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Candidates", exact: true })).toHaveCount(0);
  const dateParts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Hong_Kong",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const today = ["year", "month", "day"]
    .map((type) => dateParts.find((part) => part.type === type)?.value ?? "")
    .join("-");
  await page.goto(
    `${base}/dashboard/?candidate_id=${activeCandidateId}&created_from=2999-12-31`,
  );
  const createdFrom = page.getByLabel("Application created date — from", { exact: true });
  await expect(createdFrom).toHaveAttribute("max", today);
  await expect(createdFrom).toHaveValue(today);
  await createdFrom.fill("2999-12-31");
  await expect(createdFrom).toHaveValue(today);
  await page.getByRole("link", { name: "My profile", exact: true }).click();
  await page.getByRole("button", { name: "Edit profile", exact: true }).click();
  await page.getByLabel("Full name", { exact: true }).fill(label);
  await page
    .getByLabel("Email", { exact: true })
    .fill(`public-${Date.now()}@example.com`);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("heading", { name: label, exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: label, exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Applications", exact: true }).click();
  await page.getByRole("button", { name: "Board", exact: true }).click();
  await expect(page.locator(".kanban-wrap")).toBeVisible();
  await expect(page.locator(".kanban-column")).toHaveCount(7);
  await page.getByRole("button", { name: "Table", exact: true }).click();
  await page.getByRole("link", { name: "Job listings", exact: true }).click();
  await page.getByRole("button", { name: "Add job", exact: true }).click();
  await page.getByLabel("Job title", { exact: true }).fill(label);
  await page.getByRole("dialog", { name: "Add job", exact: true }).getByLabel("Company", { exact: true }).selectOption({ index: 1 });
  await page.getByLabel("Employment type", { exact: true }).selectOption("FullTime");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await page.getByRole("row").filter({ hasText: label }).getByRole("button", { name: "Apply", exact: true }).click();
  await expect(page).toHaveURL(/application\/.+id=/);
  await page.getByLabel("Next status").selectOption("Applied");
  await page
    .getByRole("button", { name: "Update status", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Add interview", exact: true })
    .click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(
    page.getByText("Round 1 · Video", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Record offer", exact: true }).click();
  await page.getByLabel("Salary amount", { exact: true }).fill("25000.00");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Edit offer", exact: true }),
  ).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole("button", { name: "Edit offer", exact: true }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Overview", exact: true }).click();
  const metrics = page.locator(".metrics .metric-value");
  await expect(metrics.nth(0)).toHaveText(String(baseline.total + 1));
  await expect(metrics.nth(1)).toHaveText(`${((baseline.interviewed + 1) / (baseline.submitted + 1) * 100).toFixed(1)}%`);
  await expect(metrics.nth(2)).toHaveText(`${((baseline.offered + 1) / (baseline.submitted + 1) * 100).toFixed(1)}%`);
  await expect(metrics.nth(3)).toHaveText(`${((baseline.both + 1) / (baseline.interviewed + 1) * 100).toFixed(1)}%`);
  await expect(page.getByLabel("Submission date — from", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Last 30 days", exact: true }).click();
  await expect(page).toHaveURL(/trend_start=/);
  await expect(metrics.nth(0)).toHaveText(String(baseline.total + 1));
  await expect(
    page.getByText("Interactive demo · changes are saved in this browser", {
      exact: true,
    }),
  ).toBeVisible();
});
