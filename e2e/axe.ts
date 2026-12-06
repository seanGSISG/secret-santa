import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";

/** The width and height of a phone, the second layout of every screen. */
export const PHONE = { width: 390, height: 844 };

/**
 * Checks the screen on the page with axe (WCAG 2.2 A and AA: labels, contrast, names, roles) at
 * the size of the page and again at the size of a phone, then restores the size. A finding fails
 * the journey with its rule, its help text, and the elements.
 *
 * @example
 * await expectAccessible(page, "Today");
 */
export async function expectAccessible(page: Page, screen: string): Promise<void> {
  const size = page.viewportSize();
  await expectNoViolations(page, screen);
  if (size === null) return;
  await page.setViewportSize(PHONE);
  await expectNoViolations(page, `${screen} (phone)`);
  await page.setViewportSize(size);
}

async function expectNoViolations(page: Page, screen: string): Promise<void> {
  const { violations } = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  const findings = violations.map(
    (violation) =>
      `${violation.id}: ${violation.help} (${violation.nodes.map((node) => node.target.join(" ")).join(", ")})`,
  );
  expect.soft(findings, `Accessibility of ${screen}`).toEqual([]);
}
