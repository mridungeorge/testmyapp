# Changelog

This project follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and semantic versioning.

## 0.2.0 · 2026-12-22

### Added

- Signed-in roles. Each role signs in once and its session is reused by web, API, chat and security cases. Secrets come from `$env:NAME`.
- External origins can be allowed or stubbed. Unlisted origins are aborted and reported.
- Hosted test environments through `targets`, read-only unless `hostedWrites` is set. HTTPS and `.localhost` origins on loopback.
- App lifecycle: `app.start`, `seed`, `reset`, a production-settings guard and a `sandboxProbe`.
- Web steps: `dialog`, `dialogText`, `fault`, `offline`, `dblclick`, `upload`, `download`, `drag`, `keys`, `frame`, `audit`, `sourced`, `axe`, `vitals`, `tabOrder`, `focusVisible`.
- Client error detection: 4xx responses, console errors and failed requests fail a case. `expectErrors` and `ignoreConsole` declare intended ones.
- Client-side secret scan on every web case and exploration.
- Explorer: button-driven views, form validation checks, page audits, frame and canvas reporting, dead links, exposed `.env` and `.git/config`, and flags for paths, routes, viewports, engine, depth and budget.
- `sweep` cases that open protected routes as an anonymous visitor.
- `security` driver: headers, cookies, CORS, reflected markup, login rate limit and object access between roles.
- API cases: write methods, request headers from the environment, response shape checks, chained requests and load checks.
- Chat cases: Anthropic format, server-sent event streams, tool-call assertions, `regex`, `refuses`, latency limits and a local grounding judge.
- Device profiles for web cases. Native steps for back, rotation, keyboard, absence and partial text.
- Commands: `draft`, `retest`, `ingest`, `doctor` and `--version`.
- Every run writes `report.html`, `junit.xml`, `findings.sarif` and a hashed `manifest.json`. Optional Playwright traces.
- The ledger check verifies each pass against runner evidence with `--evidence`.
- A composite GitHub Action, `package.json`, licence, security policy and contributor guide.

### Changed

- An external request no longer blocks a case by default. Set `strictNetwork` for the earlier behaviour.
- `check --full` no longer returns a pass for results typed into the ledger. Manual observations need a reviewer and limit the decision to REVIEW.
- A case that clicks a control such as Save without a readback, or a reload and assertion, is reported as unverified.
- Each web case waits up to three seconds for the network to settle before its final check.

### Added later in the same version

- Visual baselines, popup and tab steps, clipboard checks, video, network and processor throttling, median load metrics and resuming an exploration.
- Security checks for cross-site requests, sessions after sign-out and dependency advisories.
- Chat: custom request shapes, thread IDs, cancelling a stream and a hosted judge.
- An Electron driver, a one-level native walk, and an experimental workflow for an Android emulator and Electron.

### Learned from real apps

The runner was tried on two working apps, Cloudforge and a private one. It found a double click that created two designs and a button whose label was the same colour as its background. It also showed where the runner itself was wrong:

- One failed background request ended the whole exploration. It is now reported once and the exploration goes on. `--expect-error STATUS:/path` declares a service you have not connected.
- The explorer followed the same navigation links from every page. Each address is now followed once, new addresses come first, and lists of similar pages are sampled.
- Accessibility rules ran during entrance animations and gave different answers each time. They now wait for the page to settle.
- The cross-site request check failed apps whose cookie setting already protects them. That is now a follow-up. The sign-in limit check tries 30 times and says how far it got.
- Audits no longer flag text kept for screen readers, transparent or collapsed content, or floating panels that cover the page.

### Design repair

- `["audit","slop"]` and the explorer measure ten signs of a generic AI design. The audit fails on three or more on a screen, and exploration only advises.
- An `unslop` mode in the skill, and a `compare` command that passes a redesign only if everything that worked still works. Informed by [Hallmark](https://github.com/nutlope/hallmark) (MIT) and [Unslop](https://github.com/heydamir/unslop) by Damir Sokolovsky (CC BY 4.0).

### Fixed

- The `fits` step and the explorer missed sideways scrolling on phone device profiles, because the emulated window grows to fit the content. Both now compare against the layout width.

### Documentation

- A demo shop with seven planted defects (`docs/shop-demo.cjs`), a shorter README, and animations drawn from its real output (`docs/media/`).

### Not built or not proven

- Tauri and other non-Electron desktop frameworks. Use a computer case and `ingest`.
- Canvas content and closed shadow DOM. They are reported for a visual check.
- Built-in chat suites for prompt injection and memory. Write those turns in the plan.
- The hosted judge has only run against a local double.
- The native steps and walk have only run against a simulated Appium server. `devices.yml` is the first real-device run and has not been started.
- Nothing has run on Firefox, WebKit, macOS or Windows. Those CI jobs are marked experimental.
- The release workflow and the composite Action have not run.

## 0.1.0

- First public version: the skill, eight guides, the ledger helper and the loopback browser, API, chat, Appium and Maestro drivers.
