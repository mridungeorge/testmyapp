# Test My App

An app-testing skill for Claude Code, ChatGPT and Codex. It maps user journeys, exercises the running product, and reports what passed, failed or couldn't be tested. Ask it to fix a bug and it checks the repair twice on the final build.

[Download the Claude ZIP](https://github.com/mridungeorge/testmyapp/raw/refs/heads/main/dist/test-my-app.zip) · [Standalone Markdown](dist/standalone/SKILL.md) · [Read the skill](SKILL.md)

![Illustrated QA run. Adding Hat twice creates a duplicate. After the fix, two fresh runs each save one hat.](assets/qa-demo.gif)

*Example from a packing-list app.* Both attempts said “Saved”. Reopening the list revealed the duplicate.

## Get started

### Claude Code

From your project root, install the skill for this project. If the destination already exists, review it before updating.

```sh
git clone --depth 1 https://github.com/mridungeorge/testmyapp.git .claude/skills/test-my-app
```

For all your local projects, use `~/.claude/skills/test-my-app` as the destination instead. Open Claude Code in the app you want to test and run the preflight check.

```text
/test-my-app preflight
```

Check that the app is connected to test services and that the required browser, emulator or device is available. Then choose a run.

| Request | What happens |
| --- | --- |
| `/test-my-app smoke` | Check startup, the main task and recovery from an error. |
| `/test-my-app full` | Audit the discovered features without editing product code. |
| `/test-my-app changed` | Follow the impact of recent changes into adjacent workflows. |
| `/test-my-app retest` | Replay previous failures against the current build. |
| `/test-my-app release fix` | Check the release candidate, repair confirmed issues locally, add regression tests and verify the fixes. |

### Claude app

Download [the upload package](https://github.com/mridungeorge/testmyapp/raw/refs/heads/main/dist/test-my-app.zip) and leave it zipped. In [Claude Plugins](https://claude.ai/plugins), choose **Add → Upload plugin**. If your sidebar shows **Customize**, use **Skills → Create skill → Upload a skill**. Enable the skill and give Claude access to the project or a test build.

### ChatGPT and Codex

Use the [standalone file](dist/standalone/SKILL.md) in a session with project access, or install the skill folder in your supported skills directory. Try this request.

> Use Test My App to check checkout on desktop and mobile with sandbox payments. Verify the order survives a reload and appears exactly once. Report any unavailable devices and give me a regression test for each confirmed bug.

## What gets tested

| Area | Example |
| --- | --- |
| [Product coverage](references/coverage.md) | Compare product promises, visible controls, routes and existing tests. Flag missing workflows. |
| [Browser, desktop and mobile](references/hands-on.md) | Complete a task as a user, interrupt it, retry and check the final state. |
| [Design and accessibility](references/product-quality.md) | Check keyboard navigation, narrow screens, generic AI copy, fake metrics and dead controls. |
| [Engineering and AI](references/engineering.md) | Reconcile totals, review permissions, test error recovery and verify that an AI action actually happened. |
| [Release readiness](references/strategy.md) | Review billing, restore a synthetic backup, check monitoring and inspect tests for false positives. |

Where supported, the agent separates discovery, testing, fixes and verification across specialists. Otherwise it runs those passes sequentially. A single owner controls edits and desktop interaction.

## Understand the result

The [coverage ledger](references/ledger.md) connects each discovered feature to cases, expected outcomes and evidence. An untested screen stays visible as a gap. Previously failed cases need two clean attempts with distinct evidence and a documented resolution.

| Decision | Meaning |
| --- | --- |
| **HOLD** | A serious issue or unstable critical workflow remains. |
| **INCOMPLETE** | Coverage, access or verification is missing. |
| **REVIEW** | Noncritical failures need a decision. |
| **PASS FOR PLANNED SCOPE** | The recorded checks passed for the declared build and scope. |

## Tools and boundaries

- The agent uses the project's existing test suite first. The optional [Playwright runner](references/browser-runner.md) needs Node.js, Playwright Test and a browser. It targets isolated, same-origin local web apps.
- The [report helper](scripts/qa.py) uses Python 3.9+ with no extra packages. It checks recorded results. The agent runs the tests and evaluates the evidence.
- Use disposable data, test identities and sandbox services. The skill gives no new permissions and does not deploy. Desktop control, live models and physical devices require separate access.
- Web emulation tests a layout. Native behaviour needs a device or emulator. A passing run covers only the documented scope and provides no security certification.

[Research and testing references](references/sources.md)
