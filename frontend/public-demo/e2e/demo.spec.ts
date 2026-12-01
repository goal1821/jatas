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
  await expect(page.getByText("100.0%", { exact: true })).toHaveCount(3);
  await expect(
    page.getByText("Interactive demo · changes are saved in this browser", {
      exact: true,
    }),
  ).toBeVisible();
});
