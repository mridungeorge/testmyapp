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

## Screen-by-screen execution

Build the inventory from both the project and the running product. Start with a fresh role, visit the entry point and walk every safe branch. Repeat after signing in, opening a record, expanding overflow menus, switching tabs, choosing filters, entering an invalid value, encountering an error and changing a permitted setting. Observe new controls after each transition, including content inside dialogs, frames, virtualised lists and native sheets. Track visited screen, role, state and client together. Never blindly click everything, especially live controls with external effects.

For each action, capture where focus started, which labelled control was used, what appeared and what persisted. Check mouse or touch and keyboard activation where applicable. Verify validation messages, enabled and disabled states, navigation, cancellation, repeated activation and back behaviour. Compare full and compact layouts with long values. Include each expected upload, download, print preview, notification or handoff using isolated fixtures. Confirm count, file contents, state and recipient in a test sink. Log unsupported hardware or risky actions as blocked.

## Chat from screen to outcome

Use an isolated conversation and a known test dataset. For example, give two synthetic branches different stock levels. Ask for one branch, follow up with a changed date or branch, and compare both responses with independent fixture calculations. Follow links and citations. Use the actual composer, send button, keyboard shortcut, retry and stop controls. Check the final answer after completion. A prompt echo or partial stream cannot satisfy the assertion.

Verify context after a correction, a new conversation, account change and app restart. Test attachments, Markdown, tables, charts, copy, export, feedback, edit, history, deletion of disposable threads and voice controls if present. Check accessible announcements and scrolling while messages stream. Simulate timeout or rejection in an approved local test double. Verify retained input, recovery and exactly one completed response after retry. Distinguish simulated recovery from a real model reply.

For any tool action, record the user intent, permitted scope, preview, confirmation, cancellation, expected parameters, service result, independent readback and audit record. Compare the same operation through a normal non-chat screen when possible. A model claiming success is insufficient. Check the tool's ordinary policy tests and privacy constraints. Never send customer records, credentials or a live business action as a test.
