<p align="center">
  <img src="assets/hero.svg" alt="Test My App. Find the bug. Verify the fix. Seven checks fail on a demo shop, then each passes twice on the repaired build." width="100%">
</p>

<p align="center">
  <a href="https://github.com/mridungeorge/testmyapp/actions/workflows/qa.yml"><img src="https://github.com/mridungeorge/testmyapp/actions/workflows/qa.yml/badge.svg" alt="Runner verification status"></a>
  <a href="CHANGELOG.md"><img src="https://img.shields.io/badge/version-0.2.0-4392F7?style=flat-square" alt="Version 0.2.0"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/licence-MIT-11AE5B?style=flat-square" alt="MIT licence"></a>
</p>

<p align="center">
  <a href="#install"><strong>Install</strong></a> &nbsp;·&nbsp;
  <a href="#try-the-demo">Try the demo</a> &nbsp;·&nbsp;
  <a href="#how-it-works">How it works</a> &nbsp;·&nbsp;
  <a href="#what-it-checks">What it checks</a> &nbsp;·&nbsp;
  <a href="#use-it-in-ci">CI</a> &nbsp;·&nbsp;
  <a href="#what-it-does-not-prove">Limits</a>
</p>

# Test My App

**A skill that makes your coding agent test your app like a person would, then prove what it found.**

An app can say “Order placed” when the order was never saved. Test My App clicks the button, then asks the server whether the order is there. If it isn't, that's a failure with a screenshot. With your permission the agent repairs it, and the same check has to pass twice on the new build before it counts as fixed.

## See it catch seven bugs

<p align="center">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="assets/demo-still.png">
    <img src="assets/demo.gif" alt="The runner explores a small shop, then fails seven checks: an order that is never saved, a typed-in revenue figure, an open admin page, a payment key in the page, a dead Help link, sideways scrolling on a phone and an unlabelled field. After the repair, all seven pass twice." width="100%">
  </picture>
</p>

This is the [demo shop](docs/shop.cjs) in this repository. It has seven planted bugs, and each one looks fine at a glance. The screenshots and results come from a real run, paced for reading. Exploring alone found four of them. The other three needed a plan that said what should happen.

### And on real apps

Planted bugs prove little, so we ran it on two working apps by the same author.

| App | What it found | Result |
| --- | --- | --- |
| [Cloudforge](https://github.com/mridungeorge/Cloudforge), whose own tests were all passing | A double click on “New design” created two designs | [Fix proposed](https://github.com/mridungeorge/Cloudforge/pull/1), retested, and 12 other checks still passed |
| A private Next.js app with over 100 pages | A main button with its label in the same colour as its background | Fix proposed and measured again |

Those runs also exposed five places where this tool was wrong, including false alarms. They are fixed and listed in the [changelog](CHANGELOG.md).

### Try the demo

You need Node 22 or newer. Everything stays on your machine.

```sh
git clone https://github.com/mridungeorge/testmyapp.git
cd testmyapp
npm ci
npx playwright install chromium
node docs/shop-demo.cjs demo-run
```

Then open `demo-run/before/report.html` in your browser. Every run writes one of these:

<p align="center">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="assets/report-still.png">
    <img src="assets/report.gif" alt="Scrolling through the HTML report. It opens with a red HOLD decision, then shows each failed check with its reason and screenshot." width="860">
  </picture>
</p>

## How it works

<p align="center">
  <img src="assets/how-it-works.svg" alt="Your app is explored, then your agent writes a plan. The runner carries it out and checks what was saved. Your agent fixes failures and the runner retests twice. Every pass is matched to saved evidence before the decision. A fix that still fails goes back to the agent." width="100%">
</p>

Your coding agent does the thinking: what the app promises, what each check should expect, and how to repair a failure. The runner does the clicking and keeps the evidence. If nothing fails, the run goes straight to checking the proof.

| Decision | Meaning |
| --- | --- |
| **HOLD** | A serious problem is open, or a critical check failed. |
| **INCOMPLETE** | Something wasn't tested, was blocked, or has no proof. |
| **REVIEW** | Only smaller problems remain, or a pass rests on someone's word. |
| **PASS FOR PLANNED SCOPE** | Every planned check passed for this build. |

A full decision won't accept a result that was typed in. Each pass has to match a file the runner saved, by hash and by build. See the [ledger guide](references/ledger.md).

## Install

### Claude Code

Run this from your app's folder:

```sh
curl -fL https://github.com/mridungeorge/testmyapp/raw/refs/heads/main/dist/test-my-app.zip -o test-my-app.zip
mkdir -p .claude/skills
unzip -n test-my-app.zip -d .claude/skills
```

Then ask for a run:

```text
/test-my-app full

Start with a new user. Create a draft, edit it, close the app and reopen it.
Check that the latest version appears exactly once.
```

| Ask for | You get |
| --- | --- |
| `preflight` | What's installed, reachable and missing. Nothing is changed. |
| `smoke` | Startup, one main task, one failure and its recovery. |
| `changed` | The parts of the app a change could affect. |
| `full` | Every screen, role and feature the agent can find. |
| `retest` | An earlier bug, checked again along with its neighbours. |
| `release` | A full run on a clean build, with a release decision. |
| `unslop` | A check for a generic AI look, with a suggested direction. |

Add `fix` to let the agent repair your code locally, as in `/test-my-app release fix`. Without it, your product code is left alone. It never deploys, spends real money or messages customers.

### Other agents

| Where | How |
| --- | --- |
| Codex | Unzip into `.agents/skills` instead, then use `$test-my-app`. |
| Claude app | Upload the [ZIP](https://github.com/mridungeorge/testmyapp/raw/refs/heads/main/dist/test-my-app.zip) under [Plugins](https://claude.ai/plugins) → Add → Upload plugin. |
| ChatGPT | Attach the [single-file version](dist/standalone/SKILL.md) in a session that can reach your project. |

To use it in every project, unzip into `~/.claude/skills` or `~/.agents/skills`. The agent needs a session that can open your running app. Installing the skill doesn't give it control of your screen.

## What it checks

**Without being told what to look for:**

- Dead links, failed requests and errors in the browser console
- Payment keys, tokens and passwords left in client code
- Pages that scroll sideways, controls that overlap, text that is cut off
- Fields and buttons with no name, and leftover placeholder content
- Forms that send when empty or accept a bad email address
- A save or delete that nothing has confirmed
- Ten signs of a generic AI look, as advice

**When the plan asks for it:**

| Area | Examples |
| --- | --- |
| Saved results | Reload, read back from the API, double-click, go offline, retry after a failure |
| Accounts and access | Sign in as each role, open private pages as a stranger, read another user's record |
| Security | Headers, cookies, cross-site requests, sign-out, login limits, known-vulnerable packages |
| AI chat | Follow-up questions, facts, refusals, tool calls, cancelling a reply |
| Accessibility | WCAG rules through axe-core, tab order, visible focus |
| Speed and looks | Load budgets, slow networks, screenshots compared with a baseline |
| Phones and desktop | Android and iOS through Appium or Maestro, Electron windows |

The [runner guide](references/browser-runner.md) has a working example of each.

## Fix a generic AI look

```text
/test-my-app unslop fix
```

The runner measures ten signs in the real browser, such as purple gradients, glows, emoji used as icons and matching card rows. The agent then suggests a direction that suits your product and waits for your yes. After the redesign, `compare` reruns every journey that worked before, so a prettier page can't quietly lose a working button.

One or two signs are only advice, because plenty of good brands use a gradient. The approach was informed by [Hallmark](https://github.com/nutlope/hallmark) and by [Unslop](https://github.com/heydamir/unslop) from [Damir Sokolovsky](https://x.com/heydamir) ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), adapted). Both go much deeper on design, and this skill works alongside either one.

## Use the runner directly

```sh
node scripts/run.cjs doctor
node scripts/run.cjs explore http://127.0.0.1:3000 look-01 --sandbox --forms validate
node scripts/run.cjs draft look-01 draft-01
node scripts/run.cjs run plan.json run-01
node scripts/run.cjs retest plan.json run-01 retest-01
node scripts/run.cjs compare run-01 run-02 compare.json
```

`explore` always ends in HOLD or INCOMPLETE, because looking around isn't proof. `draft` turns what it saw into a starting plan, which won't run until someone fills in the expected results. Each command needs a new output folder.

**Use a test copy of your app with fake data.** The runner stays on your own machine unless you list a test site, and that site is read-only by default. Passwords come from environment variables and are never written to the plan or the report. It can't tell whether a local app is connected to your live database, so check that first.

## Use it in CI

```yaml
- uses: mridungeorge/testmyapp@v0.2.0
  with:
    plan: qa/plan.json
    output-dir: qa-run
    fail-on: incomplete
```

The plan's `app` block can start your test build. The job fails on HOLD, and on INCOMPLETE unless `fail-on` is `hold`. The output folder holds the HTML report, JUnit and SARIF files.

## What it does not prove

- A pass covers the checks in the plan, on that build. It isn't a security certificate or a promise that nothing else is broken.
- The runner is verified on Linux with Chromium. Tests that don't need a browser also pass on macOS and Windows. Some Firefox and WebKit tests still fail.
- Phone steps have only run against a simulated Appium server, not a real device.
- The CI action above hasn't been run from another repository yet.
- It can't see inside canvas drawings or closed shadow DOM. It lists them for a person to check.

The [changelog](CHANGELOG.md) keeps the full list of what is not built or not proven.

## Guides

| Guide | Use it to |
| --- | --- |
| [Execution strategy](references/strategy.md) | Choose what to test first and avoid false passes |
| [Coverage](references/coverage.md) | Turn promises and roles into checks |
| [Hands-on testing](references/hands-on.md) | Work through screens, phones, command lines and APIs |
| [Product quality](references/product-quality.md) | Review design, accessibility and AI filler |
| [Engineering](references/engineering.md) | Check data, privacy, reliability and AI features |
| [Runner](references/browser-runner.md) | Write plans, with an example for every feature |
| [Ledger](references/ledger.md) | Record evidence and read the decision |
| [Sources](references/sources.md) | Find the standards behind the checks |

<details>
<summary><strong>Verify this repository</strong></summary>

<br>

```sh
python3 docs/verify.py
python3 docs/test_coverage.py -v
node --test docs/test_engine.cjs
QA_REAL_BROWSER=1 node --test docs/test_engine.cjs
```

The first command checks that the ZIP matches the source. The last one drives a real browser and includes the demo shop. The Electron test is skipped unless Electron and a display are available. See the [recorded package check](docs/run/report.md) and the [CI runs](https://github.com/mridungeorge/testmyapp/actions/workflows/qa.yml).

To redraw the pictures on this page from a fresh run:

```sh
node docs/shop-demo.cjs demo-run > demo-run.txt
python3 docs/media/svg.py demo-run
node docs/media/film.cjs demo-run demo-run.txt
```

</details>

## Contributing

Bug reports and pull requests are welcome. Start with [CONTRIBUTING.md](CONTRIBUTING.md), and report security problems [privately](SECURITY.md). Released under the [MIT licence](LICENSE).
