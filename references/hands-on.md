# Hands-on testing

## Operate the product

1. Confirm the test build, target window, test account and sandbox. Inspect the available drivers and host rules. Prefer existing project runners for repeatable tests, plus approved interactive browser or computer use for exploratory work. Use only supported tools. If an environment cannot reach the app, test independent layers and record the gap. Never bypass a host restriction.
2. Start at the user entry point in a clean test profile. Before reading implementation hints, try completing a real task as a first-time user. Note unclear terminology, dead ends, guessing, excess steps and time to first success. Then repeat as a returning user.
3. Observe the current screen and accessible controls. Choose by role and accessible name, label or stable test ID. Act with actual clicks, keyboard, typing, touch, drag or scrolling. Re-observe after transitions. Confirm the active target before typing or committing. If only pixels are available, use a fresh screenshot, verify focus and check the outcome after each action.
4. Record the initial, intermediate, failure and final state for each critical journey. Inspect the actual rendering alongside the accessibility tree. A screenshot alone does not prove an interaction works. Never use direct state manipulation, DOM writes or an internal API to stand in for a UI action. Use fixtures for setup and independent reads for verification.
5. Check success against a separate observable result. Reopen records, reload, restart, inspect a test outbox, parse a generated export or confirm downstream state. Use a unique fixture per run. Check absence of duplicate side effects. Compare an error followed by retry against the same contract.
6. Keep minimal redacted evidence with case IDs, client, OS, viewport, build, expected and observed result. Where permitted, inspect console errors, failed requests and trace timing. Keep sensitive screenshots, storage state and raw traces out of source control. Use text observations when capture is unsafe. Restore test state.

## Adapt to the platform

| Platform | Preferred approach | Additional journeys |
| --- | --- | --- |
| Web and PWA | Existing browser suite, Playwright or supported interactive browser | Navigation, reload, direct links, clean profile, installed state, stale caches, keyboard, download and back |
| Desktop | Supported native computer control, platform UI automation or compatible Appium driver | Install or launch a test build, resize, scale, switch windows, shortcuts, menus, dialogs, safe file picker, sleep and restart |
| Electron or webview | Existing application harness plus native shell pass | Window lifecycle, file integration, shortcuts, offline state and renderer recovery |
| Android and iOS | Existing instrumentation, UI Automator, XCUITest, Maestro or compatible Appium driver on an approved device or emulator | Permissions, soft keyboard, rotation, background, interruptions, deep links, back gestures, cold launch, offline sync |
| API, CLI and workers | Invoke documented public operations using the project harness, temporary directories and fixtures | Exit codes, output schema, stderr, empty input, retries, cancellation, startup and recovery |

Mobile viewport emulation covers a layout only. Browser automation cannot establish native integration. Identify actual physical devices, emulators and missing targets by name.

## Make the test reusable

Use existing test conventions and scripts. For web tests prefer accessible locators, isolated contexts, deterministic fixture setup, auto-retrying assertions and explicit business postconditions. Avoid fixed delays and positional selectors. Start with the highest-risk missing test. Run against the original and fixed builds. Capture traces only when permitted and inspect failures before accepting diffs.

Example pattern for an isolated Playwright Test project with a configured local base URL and unique disposable records. Adapt every label, route and assertion from observations. Use the actual application runner.

```ts
import { test, expect } from '@playwright/test'
import { randomUUID } from 'node:crypto'

test('a saved draft survives reload exactly once', async ({ page }) => {
  const title = 'QA-' + randomUUID()
  await page.goto('/drafts')
  await page.getByRole('button', {name: 'New draft'}).click()
  await page.getByLabel('Title').fill(title)
  await page.getByRole('button', {name: 'Save draft'}).click()
  await expect(page.getByRole('status')).toContainText('Saved')
  await page.reload()
  const saved = page.getByText(title, {exact: true})
  await expect(saved).toHaveCount(1)
  await expect(saved).toBeVisible()
})
```

Add a separate failed-save case using an approved local fake. Verify no false success, input preservation, retry and one persisted result. Reset disposable data through the test harness. Run representative browser engines when supported. Keep each screenshot baseline tied to its OS, browser, font set, viewport and state. Compare like with like. Preserve failing screenshots and require review for intentional visual changes.
