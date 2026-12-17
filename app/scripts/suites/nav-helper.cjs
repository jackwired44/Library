// Shared navigation for suites, after 2026-12-16.
//
// Per Jack: "i need all leads main scanner and lists thats it really".
// Every other view moved into Settings (components/Settings.tsx) — kept,
// not deleted. This tries the sidebar first and falls back to the Settings
// directory, so a suite reaches a view wherever it currently lives and a
// later nav change needs one edit here rather than twenty.
async function openView(page, name) {
  const side = page.locator('.side-nav-btn', { hasText: name }).first();
  if (await side.count().catch(() => 0)) {
    try { await side.click({ timeout: 2000 }); return; } catch { /* fall through */ }
  }
  await page.locator('.side-nav-btn', { hasText: 'Settings' }).first().click();
  await page.waitForTimeout(300);
  await page.locator(`button[aria-label="Open ${name}"]`).first().click();
}
module.exports = { openView };
