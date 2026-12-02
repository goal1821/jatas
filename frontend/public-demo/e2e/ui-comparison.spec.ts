import { expect, test } from "@playwright/test";

test("capture the original dashboard and the isolated UI preview", async ({
  page,
}, testInfo) => {
  test.skip(process.env.COMPARE_SCREENS !== "1", "Screenshots are captured by the isolated preview workflow.");
  const mainPath = process.env.SCREENSHOT_MAIN_PATH || "/jatas";
  const previewPath = process.env.SCREENSHOT_PREVIEW_PATH || "/jatas/preview";

  await page.goto(`${mainPath}/dashboard/`);
  await expect(
    page.getByRole("heading", { name: "Your search, at a glance" }),
  ).toBeVisible();
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await expect(page.getByText("Total applications", { exact: true })).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath(`dashboard-before-${testInfo.project.name}.png`),
    fullPage: true,
  });

  await page.goto(`${previewPath}/dashboard/`);
  await expect(
    page.getByRole("heading", { name: "Your search, at a glance" }),
  ).toBeVisible();
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await expect(page.getByText("Total applications", { exact: true })).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath(`dashboard-after-${testInfo.project.name}.png`),
    fullPage: true,
  });
});
