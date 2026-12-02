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
  await expect(page).toHaveURL(/candidate_id=\d+/);
  const activeCandidateId = new URL(page.url()).searchParams.get("candidate_id");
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
  const createdFrom = page.getByLabel("Created from", { exact: true });
  await expect(createdFrom).toHaveAttribute("max", today);
  await expect(createdFrom).toHaveValue(today);
  await createdFrom.fill("2999-12-31");
  await expect(createdFrom).toHaveValue(today);
  await page.getByRole("link", { name: "Candidates", exact: true }).click();
  await page
    .getByRole("button", { name: "Add candidate", exact: true })
    .click();
  await page.getByLabel("Full name", { exact: true }).fill(label);
  await page
    .getByLabel("Email", { exact: true })
    .fill(`public-${Date.now()}@example.com`);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  const currentCandidate = page.getByLabel("Current candidate", { exact: true });
  const candidateId = await currentCandidate
    .getByRole("option", { name: label, exact: true })
    .getAttribute("value");
  expect(candidateId).toBeTruthy();
  await currentCandidate.selectOption({ label });
  await expect(page).toHaveURL(new RegExp(`candidate_id=${candidateId}(?:&|$)`));
  await expect(currentCandidate).toHaveValue(candidateId!);
  await page.getByRole("link", { name: "Applications", exact: true }).click();
  await page.getByRole("button", { name: "Board", exact: true }).click();
  await expect(page.locator(".kanban-wrap")).toBeVisible();
  await expect(page.locator(".kanban-column")).toHaveCount(7);
  await page.getByRole("button", { name: "Table", exact: true }).click();
  await page
    .getByRole("button", { name: "New application", exact: true })
    .click();
  await page
    .getByLabel("Job listing", { exact: true })
    .selectOption({ index: 1 });
  await page.getByRole("button", { name: "Save", exact: true }).click();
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
  await expect(page.locator(".metrics .metric-value").filter({ hasText: "100.0%" })).toHaveCount(3);
  await expect(
    page.getByText("Interactive demo · changes are saved in this browser", {
      exact: true,
    }),
  ).toBeVisible();
});
