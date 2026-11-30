// Screenshots of the populated app at four widths, for review and the docs, with two checks on every page: it has
// rendered real content (never a blank capture), and nothing is wider than the screen (no horizontal clipping).
// Not part of the normal test run: SCREENS=1 npx playwright test screens   (after `npx tsx scripts/demo-data.ts` from app/)
import { expect, type Page, test } from "@playwright/test";
import { signIn } from "./helpers";

const DIR = process.env.RELAY_SHOTS_DIR ?? "../../docs/screenshots/v1.2";
const SIZES = {
  desktop: { width: 1440, height: 900 },
  laptop: { width: 1024, height: 768 },
  tablet: { width: 768, height: 1024 },
  mobile: { width: 390, height: 844 },
} as const;
const API = process.env.RELAY_API_URL ?? "http://localhost:3001";

test.skip(!process.env.SCREENS, "screenshots run only with SCREENS=1");

async function find(filter: Record<string, unknown>, title?: RegExp): Promise<string> {
  const login = await (await fetch(`${API}/auth/username/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username: "morgan", password: "relay-demo-2026" }) })).json();
  const res = await fetch(`${API}/operations/search-cases`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${login.sessionId}` }, body: JSON.stringify({ json: { pageSize: 100, ...filter } }) });
  const items = (await res.json()).json.items as { id: string; title: string }[];
  const hit = title ? items.find((c) => title.test(c.title)) : items[0];
  if (!hit) throw new Error(`no case matching ${JSON.stringify(filter)} ${title ?? ""}`);
  return hit.id;
}

/** Waits for the page's own content, checks it fits the screen, then captures the whole page. */
async function shoot(page: Page, name: string, size: string, ready: () => Promise<unknown>) {
  await ready();
  await page.waitForLoadState("networkidle").catch(() => undefined);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(400);
  const overflow = await page.evaluate(() => {
    const wide = [...document.querySelectorAll("body *")].filter((el) => el.getBoundingClientRect().right > innerWidth + 1 && getComputedStyle(el).position !== "fixed");
    return { scroll: document.documentElement.scrollWidth - innerWidth, culprits: wide.slice(0, 3).map((el) => `${el.tagName.toLowerCase()}.${String(el.className).slice(0, 60)}`) };
  });
  expect(overflow.scroll, `${name} at ${size} is wider than the screen: ${overflow.culprits.join(" | ")}`).toBeLessThanOrEqual(1);
  await page.screenshot({ path: `${DIR}/${name}-${size}.png`, fullPage: true });
}

for (const [size, viewport] of Object.entries(SIZES)) {
  test(`manager screens, ${size}`, async ({ browser }) => {
    const page = await signIn(browser, "morgan", viewport);
    await page.goto("/ops");
    await shoot(page, "manager-command-center", size, () => expect(page.getByRole("heading", { name: "Your move" })).toBeVisible());
    await page.goto(`/ops/cases/${await find({}, /kitchen sink/i)}`);
    await shoot(page, "manager-case-approval", size, () => expect(page.getByRole("heading", { name: "Approve the estimate" })).toBeVisible());
    await page.goto(`/ops/cases/${await find({}, /air conditioner|cooling/i)}`);
    await shoot(page, "manager-case-discovery", size, () => expect(page.getByTestId("candidate").first()).toBeVisible());
    await page.goto(`/ops/cases/${await find({ status: ["IN_PROGRESS"] })}`);
    await shoot(page, "manager-case-budget", size, () => expect(page.getByRole("heading", { name: /More money requested/ })).toBeVisible());
    await page.goto("/ops/cases");
    await shoot(page, "manager-inbox", size, () => expect(page.getByRole("heading", { name: "Cases", exact: true })).toBeVisible());
    if (size === "desktop" || size === "mobile") {
      await page.goto("/ops/vendors");
      await shoot(page, "manager-vendors", size, () => expect(page.getByRole("heading", { name: "Vendors", exact: true })).toBeVisible());
      await page.goto("/ops/settings");
      await shoot(page, "manager-settings", size, () => expect(page.getByRole("heading", { level: 1 })).toBeVisible());
      await page.goto("/ops/diagnostics");
      await shoot(page, "manager-diagnostics", size, () => expect(page.getByRole("heading", { name: "Diagnostics" })).toBeVisible());
    }
  });
  test(`resident screens, ${size}`, async ({ browser }) => {
    const page = await signIn(browser, "priya", viewport);
    await page.goto("/my");
    await shoot(page, "resident-requests", size, () => expect(page.getByRole("heading", { name: "My requests" })).toBeVisible());
    await page.goto(`/my/cases/${await find({}, /kitchen sink/i)}`);
    await shoot(page, "resident-case", size, () => expect(page.getByTestId("next-action")).toBeVisible());
    await page.goto("/my/report");
    await page.getByRole("tab", { name: "Chat with Relay" }).click();
    await shoot(page, "resident-report-chat", size, () => expect(page.getByLabel("Message to Relay")).toBeVisible());
    await page.getByRole("tab", { name: "Talk to Relay" }).click();
    await shoot(page, "resident-report-voice", size, () => expect(page.getByRole("button", { name: "Start talking" })).toBeVisible());
    await page.getByRole("tab", { name: "Use the form" }).click();
    await shoot(page, "resident-report-form", size, () => expect(page.getByLabel("Describe it")).toBeVisible());
  });
  test(`contractor screens, ${size}`, async ({ browser }) => {
    const page = await signIn(browser, "jo", viewport);
    await page.goto("/jobs");
    await shoot(page, "contractor-jobs", size, () => expect(page.getByRole("heading", { name: "My jobs" })).toBeVisible());
    await page.goto(`/jobs/${await find({ status: ["IN_PROGRESS"] })}`);
    await shoot(page, "contractor-job", size, () => expect(page.getByTestId("next-action")).toBeVisible());
  });
}
