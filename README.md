<div align="center">
  <img src="assets/banner.png" alt="Test My App. Find the bug. Verify the fix. The local package check passed eight of eight cases." width="100%">
</div>

<p align="center">
  <a href="SKILL.md"><img src="https://img.shields.io/badge/SKILL.md-Claude_Code_%7C_Codex_%7C_ChatGPT-D97757?style=flat-square" alt="SKILL.md for Claude Code, Codex and ChatGPT"></a>
  <a href="references/hands-on.md"><img src="https://img.shields.io/badge/targets-web_%7C_native_%7C_API_%7C_CLI-4392F7?style=flat-square" alt="Web, native, API and CLI testing"></a>
  <a href="references/browser-runner.md"><img src="https://img.shields.io/badge/browser-Playwright-A376E9?style=flat-square" alt="Optional Playwright runner"></a>
  <a href="https://github.com/mridungeorge/testmyapp/actions/workflows/qa.yml"><img src="https://github.com/mridungeorge/testmyapp/actions/workflows/qa.yml/badge.svg" alt="Latest runner verification"></a>
  <a href="docs/run/report.md"><img src="https://img.shields.io/badge/recorded_package_checks-8%2F8-11AE5B?style=flat-square" alt="Recorded local package run, eight checks passed"></a>
</p>

<p align="center">
  <a href="https://github.com/mridungeorge/testmyapp/raw/refs/heads/main/dist/test-my-app.zip"><strong>Download Claude ZIP</strong></a> &nbsp; · &nbsp;
  <a href="dist/standalone/SKILL.md">Standalone Markdown</a> &nbsp; · &nbsp;
  <a href="#install">Install</a> &nbsp; · &nbsp;
  <a href="#run-the-automation">Automation</a> &nbsp; · &nbsp;
  <a href="#your-first-run">First run</a> &nbsp; · &nbsp;
  <a href="docs/run/report.md">Open a real report</a>
</p>

# Test My App

**Give your coding agent a running app and a user goal. Test My App guides it through the workflow, checks the result, and turns failures into reproducible tests. With your permission, it repairs the code locally and verifies each fix twice.**

A checkout can show “Order placed” even when the order never reaches the dashboard. A convincing test opens the dashboard as the right user, finds the matching order, checks the total and confirms that retrying didn't create a second order. That final check is the difference between a successful click and a working feature.

The skill works across projects. It uses the test tools already available, records missing access and keeps a list of every discovered screen, command and integration that still needs evidence.

## Run the automation

Open a project in Claude Code and use `/test-my-app release fix` for local repairs and two independent retests. Use `/test-my-app full` for an audit. In ChatGPT or Codex ask for the same run with your project and screen tools available. The agent writes the scenarios, operates the available drivers and investigates the remaining queue.

| Driver | What runs | What you need |
| --- | --- | --- |
| [Playwright](scripts/web.cjs) | Explore navigation, probe eligible inputs, take screenshots, exercise forms and check saved results across viewports. Sign in test roles once and reuse the session, answer confirm dialogs, and fail on 4xx responses, console errors and failed requests | Playwright and a browser, plus an isolated HTTP app on loopback. List any external service origins to allow or stub |
| [API and chat](scripts/run.cjs) | Check response fields, guest permissions, privacy markers, multi-turn replies, numeric facts and independent side effects. Send signed-in and write requests (POST, PUT, PATCH, DELETE) | Local test endpoints, expected facts and approval for any live model calls. Credentials come from environment variables |
| [Appium and Maestro](scripts/device.cjs) | Collect native controls with Appium, tap, type and verify outcomes on Android or iOS. Appium also supports packaged Windows apps. | A named test device or app and installed drivers |
| Computer use | The agent opens the intended screen, reviews layout, operates custom controls and checks the result. The runner writes a handoff and validates the recorded observation | An active host session with permission to operate that screen |
| [Security and access](scripts/security.cjs) | Check headers, cookies, CORS, reflected input, login rate limits and object access between roles. Sweep protected routes as an anonymous visitor | Sandbox roles for the access checks |

### What the runner checks without being asked

| On every web case and exploration | On exploration |
| --- | --- |
| 4xx and 5xx responses, console errors and failed requests | Links that land on an error page |
| Secrets in pages, scripts and API responses | Controls with no accessible name and placeholder-only labels |
| Requests to origins the plan does not list | Placeholder content, overlapping controls, small touch targets, clipped text |
| A save, submit or delete with no proof that it was stored | Forms that submit empty or accept an invalid email (with `--forms validate`) |
| Unexpected dialogs and popups | Embedded frames, canvases, and a readable `.env` or `.git/config` |

Each run leaves `report.html`, `junit.xml`, `findings.sarif` and a hashed `manifest.json` in its directory. See the [runner guide](references/browser-runner.md) for roles, external services, fault injection, accessibility rules, budgets, visual baselines, chat checks, the Electron driver and retests. The [changelog](CHANGELOG.md) lists what is not built or not yet proven on a real device, other browsers and other operating systems.

**[See Chromium run the demo on GitHub Actions](https://github.com/mridungeorge/testmyapp/actions/runs/50990033008/job/157418155972).** Open the local application and Chromium checks in the job log. The browser found two distinct screen states in four attempts, saved and reopened a draft, and checked a two-turn conversation. The negative test deliberately expected 13 units when the fixture returned 12. The runner caught the mismatch. The linked run predates the current sixteen engine tests. Run the commands under Verify the runner for the present suite.

### Try it on the included app

Run from a checkout with Node 22 or newer. The [disposable notes app](docs/fixture.cjs) uses local storage in memory and deterministic chat replies. The first demo verifies guest permissions, access denial, a follow-up question, cancellation and exactly one saved draft. See the [recorded results from the local app](docs/run/local-app.json).

```sh
node scripts/run.cjs preflight
node docs/demo.cjs notes-run
```

With Playwright and Chromium installed, the next demo drives the actual form, reopens the saved draft and checks a conversation at phone width. Each run needs a new directory.

```sh
node docs/demo.cjs notes-browser --browser
```

### Explore your local app

After confirming the server, storage and integrations are disposable and all data is synthetic, replace the example origin with your test server. Results stay in a fresh private directory. Use the [driver guide](references/browser-runner.md) for executable examples.

```sh
node scripts/run.cjs doctor
node scripts/run.cjs explore http://127.0.0.1:3000 discovery-01 --sandbox --forms validate
node scripts/run.cjs draft discovery-01 draft-01
node scripts/run.cjs run plan.json evidence-01
node scripts/run.cjs retest plan.json evidence-01 retest-01
```

The draft command writes a product map and a plan from the exploration. Both are refused until you fill their TODO entries and remove the draft flag. The retest command reruns what failed, twice, on a new build.

Exploration returns **INCOMPLETE** by design. It follows bounded navigation and queues actions needing an expected result. The agent uses that inventory to write `plan.json`, runs the second command and checks the remaining work. Review `report.md`, `results.json`, `queue.json` and private attachments. [Reconcile the results](references/ledger.md) against the original product scope before making any release decision. Screen control and model access come from the active environment. Installing the ZIP grants neither permission.

## See a real run

The first draft of this guide had an installation bug. On a clean project, `unzip` couldn't create `.claude/skills` because its parent directory didn't exist. Adding `mkdir -p .claude/skills` fixed it. We retried in **two fresh directories**. Both installs matched all 14 source files of that version, and the installed CLI created a new case ledger each time. The package now holds 18 files.

<div align="center">
  <a href="docs/run/install.txt"><img src="assets/qa-demo.gif" alt="An install fails with exit 2. Creating the missing directory fixes it. Two clean installs match 14 files each and the package passes eight local checks." width="880"></a>
  <br>
  <sub>Replay of captured terminal output, paced for reading. Repeated extraction lines are folded.</sub>
  <br>
  <sub><a href="docs/run/install.txt">Install transcripts</a> · <a href="docs/run/output.txt">Package checks</a> · <a href="docs/run/cases.json">Case data</a> · <a href="docs/run/report.md">Release report</a></sub>
</div>

The final screen shows [eight local checks](#reproduce-the-recorded-run) on this repository. The overwrite check expects exit code `2` because the CLI must refuse to overwrite an existing file. It verifies that the bytes stayed unchanged. The browser check covers JavaScript syntax only.

## Install

Choose one installation method for your environment. The [upload ZIP](https://github.com/mridungeorge/testmyapp/raw/refs/heads/main/dist/test-my-app.zip) contains the skill folder, eight guides and nine scripts. GitHub's **Code → Download ZIP** contains the entire repository, including documentation and the recorded run.

### Claude Code and Codex

Download [test-my-app.zip](https://github.com/mridungeorge/testmyapp/raw/refs/heads/main/dist/test-my-app.zip). Extract the single `test-my-app` folder into **one** of the following locations. The folder should contain `SKILL.md`, `references/` and `scripts/` directly.

| Host | Per project | All local projects | Invoke with |
| --- | --- | --- | --- |
| [Claude Code](https://code.claude.com/docs/en/skills) | `.claude/skills/test-my-app/` | `~/.claude/skills/test-my-app/` | `/test-my-app` |
| [Codex](https://developers.openai.com/codex/skills/) | `.agents/skills/test-my-app/` | `~/.agents/skills/test-my-app/` | `$test-my-app` |

For a fresh Claude Code installation from the terminal, run the following from your app's root. Change `.claude` to `.agents` for Codex. If you already have a copy, review it before updating.

```sh
curl -fL https://github.com/mridungeorge/testmyapp/raw/refs/heads/main/dist/test-my-app.zip -o test-my-app.zip
mkdir -p .claude/skills
unzip -n test-my-app.zip -d .claude/skills
```

### Claude app and ChatGPT

| Environment | Setup | Start here |
| --- | --- | --- |
| Claude app | Upload the [packaged skill](https://github.com/mridungeorge/testmyapp/raw/refs/heads/main/dist/test-my-app.zip) through [Plugins](https://claude.ai/plugins) → Add → Upload plugin. In the older interface use Customize → Skills. | Enable the skill and open your test project. |
| ChatGPT | Select the installed skill or attach [the self-contained Markdown file](dist/standalone/SKILL.md) in a session with project access. | Ask it to use Test My App and run preflight. |

**For desktop testing**, open the project in a session that can reach the running app. Check the selected browser, permissions and test account. For Windows and WSL, verify that the browser can reach the same local URL as the app server. Uploading source code alone gives the agent no control over your machine.

## Your first run

**1. Check access.** Start with a disposable database, test identities and sandbox services. Ask the agent to identify the build, available runners, reachable clients and missing permissions.

```text
/test-my-app preflight
```

**2. Audit the app.** Start with a user outcome you can verify. The default audit leaves your product code untouched.

```text
/test-my-app full

Start with a new user. Create a draft, edit it, close the app and reopen it.
Check that the latest version appears exactly once. Repeat with a failed
save and retry. Show which screens, roles and devices you actually tested.
```

**3. Repair confirmed defects.** Use this when you want the agent to edit your local project, add regression tests and assess a release candidate.

```text
/test-my-app release fix

Reproduce each confirmed failure before editing. Preserve the original
assertions. Run the affected workflows twice on the final build and check
neighbouring features. Give me the report and unresolved blockers.
```

The slash commands above are Claude Code examples. In other hosts, request the same run in ordinary language.

| When you need… | Ask for | What the agent checks |
| --- | --- | --- |
| A quick check after a change | `smoke` | Startup, one core task, a failure and recovery |
| A review of a patch | `changed` | Affected callers, shared components, storage and nearby screens |
| A whole-app audit | `full` | Discovered features, roles, states, platforms and integrations |
| A second look at a bug | `retest` | Original reproduction, previous evidence and adjacent behaviour |
| A release decision | `release` | A clean candidate build, operational risks and unresolved gaps |

Add **`fix`** to authorise local repairs. The skill leaves deployment, real transactions and customer communications outside the run.

## End-to-end application checks

In `full` and `release` runs the agent builds a [product map](references/ledger.md) from the project, the running interface and its documented promises. It records each screen, action and state, then follows at least one complete journey for every client and role. If a test account, emulator or model is unavailable, the report shows the gap.

| What gets tested | Evidence the agent looks for |
| --- | --- |
| Screen automation, UI and UX | Real clicks, taps, typing, focus order, layout and accessibility checks on each supported client. Inspect loading, empty and error states, misleading copy and unfinished controls. |
| Functionality and persistence | Follow a user action through the API and storage. Reopen the app and confirm the saved result independently. Retry after interruption and count records. |
| AI chat and voice | Compare answers to known data. Correct a detail, ask a follow-up, test ambiguity and missing facts, stop a stream and resume a thread. Verify speech permissions and text fallback where supported. Each chat entry needs a real model response. |
| AI tools and retrieval | Check source accuracy, role boundaries, confirmation, cancellation and the actual effect of a tool call. Verify a declined action left no change. |
| Security and privacy | Compare approved test identities against access rules. Check sign-out, input validation, permissions, configuration, dependencies and exposure of synthetic data in logs or exports. |
| Reliability and release | Measure startup and common tasks, exercise recovery, record the exact build and rerun repaired workflows twice with separate evidence. |

### Try the coverage check

The [example map](docs/examples/product.json) describes desktop chat and Android voice. Run these commands from the repository root in a fresh checkout.

```sh
mkdir -p .qa
python3 scripts/qa.py plan docs/examples/product.json > .qa/plan.json
python3 scripts/qa.py check .qa/plan.json --full
```

The expected result is **INCOMPLETE** with 58 cases planned, zero executed and exit code 1. The agent still has to operate the app, collect evidence and record the results. The checker validates the records. It cannot confirm the truth of a screenshot or discover a screen omitted from the map.

Run `python3 docs/test_coverage.py -v` to exercise the [regression tests](docs/test_coverage.py). They include missing screen evidence, replayed answers, skipped permission checks and interrupted file creation.

## How the QA team works

The lead assigns separate roles when the host supports subagents. A single agent can also run these passes in sequence. One agent controls each desktop session, and only the designated fixer edits product code.

| Stage | Owner | Evidence to collect | When to move on |
| --- | --- | --- | --- |
| 01 · Map | Product analyst | Promises, screens, roles, commands and integrations | Each discovered surface has case IDs or an explicit gap |
| 02 · Test | Journey tester | Actual actions, inputs and persisted results | The visible result agrees with an independent check |
| 03 · Reproduce | Design and engineering reviewers | Minimal steps, user impact, screenshots or redacted logs | The issue is classified as a defect, a test problem, a blocker or a suggestion |
| 04 · Fix | Local implementer | Failing regression, targeted change and affected files | The original expectation still holds and the user authorised edits |
| 05 · Retest | Verifier | Two clean runs on the final build, unique run IDs, separate evidence and the resolution | Each repaired case meets the original expectation |
| 06 · Report | QA lead | Case history, remaining risks and actionable work orders | The decision reflects open issues and missing coverage |

```mermaid
flowchart TD
  A["Map a user journey"] --> B["Run it on the target build"]
  B --> C{"Can we verify the result?"}
  C -->|Missing access| D["Record the blocker and resume step"]
  C -->|Yes| E{"Did the outcome match?"}
  E -->|Yes| F["Save evidence"]
  E -->|No| G["Reproduce and isolate the cause"]
  G -->|Audit only| H["Write a repair brief"]
  G -->|Fix authorised| I["Repair and add a regression test"]
  I --> J{"Two clean retests?"}
  J -->|No| G
  J -->|Yes| F
  D --> K["Review coverage and release risk"]
  H --> K
  F --> K
```

If a fix stalls, the agent records the remaining cause and next experiment. It continues independent checks. A blocked phone test stays open even if the narrow browser layout passes.

## What the agent looks for

| Area | A useful check | Evidence |
| --- | --- | --- |
| Product gaps | Follow each advertised feature through to completion. Look inside settings, menus, dialogs and role-specific screens. | A promise linked to its working path or a missing step |
| Design and AI-generated filler | Change a known input behind a chart. Try the main action on an empty screen. Check whether sample content looks like live data. | The exact state, what misled the user and a smaller, clearer alternative |
| Accessibility | Complete a task using the keyboard, dismiss a modal and follow focus back to its opener. | Focus order, visible labels, errors and any untested assistive technology |
| Mobile and desktop | Deny a permission, rotate or resize, background the app, then return. | Actual device or emulator, OS, app build and restored state |
| Data and APIs | Compare the dashboard, detail view and export against an independently calculated total. | Matching IDs, rounding, units, row counts and dates |
| Access and privacy | Use assigned sandbox roles and review server-side permission tests, cached records and log redaction. | Allowed operations, policy tests and remaining review gaps |
| AI and voice | Give the assistant an ambiguous request, cancel an action and check whether anything changed. | Expected tool arguments, actual side effects, grounded answers and model costs |
| Reliability | Interrupt a save, retry, reopen the record and compare counts. | No lost work, duplicate writes or false success |
| Release operations | Restore a synthetic backup into a disposable store and open it through the app. | Record counts, recovery time and unresolved dependencies |

## Read the release decision

The agent records the scope, build, case IDs, expected results and observed evidence in a [coverage ledger](references/ledger.md). The [Python helper](scripts/qa.py) checks those records. In a full check it verifies each pass against the runner's hashed output (`--evidence RUN_DIR`). A pass typed into the ledger without that proof returns INCOMPLETE, and a manually attested pass limits the decision to REVIEW. The reviewer still has to look for omitted features and misleading evidence.

| Decision | What it means | Next step |
| --- | --- | --- |
| **HOLD** | An unresolved P0 or P1 issue remains, or a critical case failed or proved unstable. | Reproduce the blocker and verify the repair. |
| **INCOMPLETE** | An area, target or case has missing coverage, blocked access or unresolved instability. | Restore access or run the missing checks. |
| **REVIEW** | Lower-priority failures remain after the higher-risk checks. | Decide whether each limitation is acceptable. |
| **PASS FOR PLANNED SCOPE** | All recorded cases passed for the stated build and scope. | Review exclusions before making a release decision. |

A change of build invalidates old passes. For a previously failing case, a single green retry still counts as unstable. A reviewer can recommend a stricter decision when the ledger misses a material risk.

## Reproduce the recorded run

To repeat the final screen, use Python 3.9+ and Node.js from a clean checkout. These checks run locally with no package installation, browser, model API key or network request.

```sh
git clone --depth 1 -c core.autocrlf=false https://github.com/mridungeorge/testmyapp.git
cd testmyapp
python3 docs/verify.py
```

On Windows, use `py -3` in place of `python3`. To save your own evidence, choose a new output directory.

```sh
python3 docs/verify.py --out .qa/my-run
python3 scripts/qa.py check .qa/my-run/cases.json
```

The verifier refuses to reuse an output directory. The report helper exits with `0` for a pass, `1` for a decision needing attention and `2` for an input error. Keep private app evidence out of source control.

| Published evidence | What you can inspect |
| --- | --- |
| [Install transcripts](docs/run/install.txt) | The failed extraction and both fresh project installs using the local release ZIP |
| [Verification code](docs/verify.py) | The eight checks and the commands they actually execute |
| [Terminal output](docs/run/output.txt) | Package size, full SHA-256 digest and individual results shown in the GIF |
| [Case ledger](docs/run/cases.json) | Recorded build, case definitions, run IDs, observations and exclusions |
| [Generated report](docs/run/report.md) | The decision, coverage table and history for the recorded run |

### What this run established

| Check | Recorded result |
| --- | --- |
| ZIP integrity and contents | 18 unique files, valid CRCs, 18 byte-for-byte source matches |
| Guide links | All eight guides resolve from the skill entry point |
| Standalone helpers | Python syntax trees match and JavaScript source text matches |
| Browser runner | The package check covers syntax. The [separate CI run](https://github.com/mridungeorge/testmyapp/actions/runs/50990033008) exercised Chromium. |
| Command line | Initialisation succeeded. Initialising an existing file left its contents intact. |
| Desktop, mobile, live AI and external services | Outside the scope of this package check |

## Run against a real app

Use the project's existing test suite first. For existing Playwright Test suites, the additional [Playwright adapter](scripts/journeys.spec.cjs) is for isolated local web apps with same-origin assets. It requires a compatible Playwright Test installation and browser. Follow the [runner guide](references/browser-runner.md) to create a journey plan from the app's actual controls. Use the project's own harness for signed-in, multi-origin, offline or real-time flows.

The agent needs an authorised browser for web interaction, an emulator or device for native behaviour, and test accounts for role-specific workflows. A successful package check provides no assurance about a separate app's security, accessibility or release readiness.

## Verify the runner

```sh
python3 docs/build.py
python3 docs/verify.py
python3 docs/test_coverage.py -v
node --test docs/test_engine.cjs
QA_REAL_BROWSER=1 node --test docs/test_engine.cjs
```

The last command requires Chromium and Playwright (`npm ci`, then `npx playwright install chromium`). It fails if the browser cannot run. With `axe-core` installed it also runs the accessibility rules. The suite ends with a full pipeline test: a product map, a real browser run, the import and the evidence check. The other engine tests use a real loopback server, a simulated Appium endpoint and generated Maestro steps. Some tests intentionally produce HOLD or INCOMPLETE to verify that incorrect outcomes are detected. Read the test summary for the suite result.

## Field guides

| Guide | Use it to… |
| --- | --- |
| [Execution strategy](references/strategy.md) | Choose the right test layer, divide work and detect false passes |
| [Coverage](references/coverage.md) | Turn product claims and user roles into cases |
| [Hands-on testing](references/hands-on.md) | Exercise browsers, native apps, CLIs and APIs |
| [Product quality](references/product-quality.md) | Review interface design, accessibility and AI-generated filler |
| [Engineering](references/engineering.md) | Check data integrity, privacy, reliability, AI and voice |
| [Browser runner](references/browser-runner.md) | Define repeatable local web journeys |
| [Ledger](references/ledger.md) | Record evidence and interpret release decisions |
| [Research and sources](references/sources.md) | Find the standards, documentation and community reports behind the checks |

## Use it in CI

```yaml
- uses: mridungeorge/testmyapp@v0.2.0
  with:
    plan: qa/plan.json
    output-dir: qa-run
    fail-on: incomplete
```

Let the plan's `app` block start your sandbox build, or start it in an earlier step. The action installs Playwright and axe-core, runs the plan, writes the report to the job summary and fails on HOLD, and on INCOMPLETE unless `fail-on` is `hold`. Upload the output directory as an artifact in your own workflow to keep the HTML report, JUnit file and SARIF.

## Licence

[MIT](LICENSE). See [SECURITY.md](SECURITY.md) to report a vulnerability and [CONTRIBUTING.md](CONTRIBUTING.md) to contribute.

<p align="center">
  <a href="https://github.com/mridungeorge/mobile-app-kit">Mobile App Kit</a> &nbsp; · &nbsp;
  <a href="https://github.com/mridungeorge/testmyapp/issues">Report an issue</a> &nbsp; · &nbsp;
  <a href="#test-my-app">Back to top</a>
</p>
