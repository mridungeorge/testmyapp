# Execution strategy

## Host and preflight

Record the app root, exact build, operating system, environment, available tools, test identities, isolated services and approved budget. Check installed tools against the project lockfile. Verify that a frontend actually points to a test backend, database, payment provider, file store, queues, email and telemetry destinations. Avoid printing environment values. If uncertain, isolate or skip affected actions. Show a short capability table with Ready, Limited or Blocked and evidence. Avoid changing system permissions or installing software silently.

### Claude

- In Claude Code invoke `/test-my-app full`, `/test-my-app release fix` or a natural-language request. Inspect the current project and relevant CLAUDE.md rules. In the Desktop Code tab prefer its browser preview for local web use. Use the authorised Chrome connection or project Playwright suite if appropriate. Use approved screen control for native app work. Check which tools exist. A loaded skill grants no new tools.
- Check whether the app, server, browser and test runner share a machine. Under Windows and WSL verify the actual accessible origin in the intended runner. Avoid changing firewall or network binding to make it work. Use the matching local environment. Under Windows use the installed Python launcher, such as `py -3`, for the report helper.
- In chat or Cowork use the supplied files and genuinely available tools. An uploaded source folder alone does not connect to the developer's desktop. Record runtime blockers. Do not equate a cloud sandbox with the user's workstation.
- Use the host's available subagents for independent read-only work when permitted. Provide relevant instructions explicitly. Give each the case IDs, limits, approved fixtures, required outcomes and evidence format. Do not assume a worker inherited project context or can share the main browser. Keep desktop interaction and final edits under one owner. In a single session use a separate verification pass and disclose that independence is limited.

## How to allocate effort

Use the fastest layer that can disprove a behaviour, plus a real end-to-end check where the connections matter. Base criticality on impact, frequency, irreversible consequences, prior incidents and changed code. Coverage of a large number of trivial cases cannot compensate for an untested critical journey.

| Layer | Typical work | Independent proof |
| --- | --- | --- |
| Unit and property | Calculations, parsing, date edges, rounding, state transitions | Hand-calculated fixtures, invariants, round trips and fixed random seeds |
| Component | Validation, disabled states, keyboard, loading, error and empty content | User-visible labels, focus and resulting state |
| Contract and integration | Service schemas, real disposable database, migrations, queues and provider fakes | Stored values, event counts, backward compatibility and known failure behaviour |
| End to end | Critical paths across real components, by role and supported client | A clean session observes the expected durable outcome |
| Exploratory | Novel sequences, interruptions, unfamiliar users, competing sessions and recovery | Reproduction steps with a fresh independent replay |

### Guard against false passes

1. Before a fix write the expected result from a user promise, separate example, authoritative calculation or accepted specification. Never use the same function under test to compute its own answer.
2. Inspect fixtures, inherited hooks, test setup, mocks and test diffs. Look for browser scripts that patch the app, responses replacing the very service under test, hidden exceptions, forced interactions, unconditional assertions, missing awaits, auto-approved snapshots, focused or skipped tests and random data hiding defects. Keep declared fakes separate from integrated results.
3. Run baseline and new regression on the unmodified behaviour. Confirm failure for the correct reason. When no failure is known, challenge important assertions with a deliberately incorrect expected value or controlled negative fixture in a separate temporary test. Check that the assertion fails. Never damage the product to create evidence.
4. For an ambiguous success, compare the final screen with an independent value and check for stale error messages. For a fixed issue use two clean attempts with distinct run identifiers and evidence references. Label confidence lower if a truly independent verifier was unavailable.
5. For intermittent failures preserve first-run evidence, seed and environment. Vary one cause at a time, such as timing, isolated fixtures or shared state. Compare isolated and suite execution. Never promote a retry-only success to a pass.

## Production-like lifecycle

Apply only to features present or promised. Record blockers for relevant but inaccessible systems.

- **Accounts and privacy.** Test onboarding, verification, expiry, logout, invitations, user removal, consent choices, export and deletion on disposable accounts. Confirm session cleanup, scope and retention expectations. Keep emails and SMS in a test inbox.
- **Billing.** In sandbox test free to paid, trial expiry, decline, cancellation, renewal, refund, delayed and duplicate notifications. Compare displayed price, currency, rounding, invoice, entitlement and provider-side state. Use provider test clocks or local doubles. Never use real payment details.
- **Recovery.** Restore a synthetic backup to a separate disposable store. Compare counts and selected records, then open them through the app. Measure elapsed recovery time and recoverable data age against stated targets. Inspect rollback compatibility and interrupted migrations on copies. Never touch the only copy.
- **Operations.** Verify a controlled local failure produces a useful redacted diagnostic and traceable request ID. Review latency, traffic, errors, saturation, stuck jobs, per-user limits and cloud spend safeguards. Route test alerts only to a local sink. Check rollback criteria and who would respond.
- **Delivery.** For changes keep fast checks on pull requests, isolated integration and critical UI tests on a candidate, broader compatibility, accessibility, performance and AI evaluations on an agreed cadence. Confirm CI exit codes, test discovery and released artefact identity. Record what was run locally versus remotely. Suggest pipeline changes only within scope. Do not enable schedules or deploy.
- **After launch.** Use only existing authorised, redacted telemetry to compare actual failure rates and journey abandonment with tested paths. Convert incidents to regression fixtures. Do not claim the product is usable for everyone without representative human feedback.

## Work order for each defect

Give the next agent a self-contained instruction with an issue ID, priority, user impact, environment, role, minimal reproduction, exact expected and observed outcomes, evidence, suspected cause with confidence, file or component, smallest repair, protected behaviour, test to add, verification command, rollback and unresolved dependencies. Keep open, fixed locally, verified, blocked and optional recommendations separate.
