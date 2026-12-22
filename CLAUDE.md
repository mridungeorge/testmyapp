# Working rules for this repo

This repo is a QA skill (`SKILL.md` and `references/`) with a runner in `scripts/`:

| File | Purpose |
| --- | --- |
| `run.cjs` | CLI, plan validation, API and chat drivers, retest, ingest, draft |
| `web.cjs` | Playwright explorer, step runner, sessions, sweeps |
| `checks.cjs` | Secret rules, page audits, text similarity |
| `security.cjs` | Header, cookie, CORS, reflection, rate-limit and object-access checks |
| `app.cjs` | Starts, seeds, resets and stops the app under test |
| `report.cjs` | HTML report, JUnit XML and SARIF |
| `device.cjs` | Appium and Maestro |
| `journeys.spec.cjs` | Playwright Test adapter |
| `qa.py` | Ledger, evidence verification and the release decision |

Tests are in `docs/test_engine.cjs` and `docs/test_coverage.py`. The fixture app is `docs/fixture.cjs`. `docs/build.py` rebuilds `dist/`. `docs/verify.py` checks the package.

For every change:

1. Read the files you will touch, plus `docs/build.py` and `docs/verify.py`.
2. Write a failing test first. Extend `docs/fixture.cjs` when a test needs a new app behaviour. Show the test failing, then make it pass.
3. Safety defaults stay strict. A new capability is opt-in through a plan field or CLI flag, is checked in `validate()`, and is off by default. Never loosen a check to make a test pass.
4. No new runtime dependency unless the task names one. Optional tools are resolved lazily and reported as BLOCKED with an install hint when absent.
5. Keep the exit codes: 0 pass, 1 fail or incomplete, 2 input error. `Mismatch` means the app is wrong (fail). `Blocked` means the run could not judge (blocked).
6. Secrets never appear in a plan, a result, a screenshot or an error message.
7. Update `references/browser-runner.md`, the README and `SKILL.md` when behaviour changes. Add a line to `CHANGELOG.md`.
8. Keep the version in `package.json` and the `runner` constant in `scripts/run.cjs` the same.
9. Run all of these before finishing:

```sh
python3 docs/build.py
python3 docs/verify.py
python3 docs/test_coverage.py -v
node --test docs/test_engine.cjs
QA_REAL_BROWSER=1 node --test docs/test_engine.cjs
```

10. Finish with the files changed, new plan fields or flags, the test output, and anything you could not verify.
