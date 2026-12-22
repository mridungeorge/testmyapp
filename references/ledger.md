# Coverage ledger and decision

For a whole app use the full procedure below. The init command is for focused checks only. Use Python 3.9+ with no extra libraries. Resolve QA to the absolute path of scripts/qa.py beside this skill. Work in a private run directory. Use a distinct filename for each saved report. Keep the ledger between fixes and append results. Never overwrite the ledger with report output.

```sh
python3 "$QA" init cases.json
# Populate the ledger from the app inventory and observed results.
python3 "$QA" check cases.json > report.md
```

The helper checks records and renders Markdown. The agent runs the app and tests, fills the records and reviews the evidence. The helper cannot tell whether observations are true or all surfaces were discovered. If Python or helper access is unavailable use the same fields and rules in a table.

## Focused example extract

```json
{
  "scope":"Draft editor, sandbox, Chromium desktop",
  "build":"rev-A",
  "targets":["web"],
  "inventory":{"Draft editor · save":["D1"],"Draft dialog":["D2"],"Draft export":[]},
  "exclusions":{"ai":"No AI functionality in this app"},
  "cases":[
    {"id":"D1","area":"workflow","mode":"web","critical":true,
     "setup":"Test editor, empty list, fresh profile",
     "task":"Add one draft, save and reload",
     "expected":"One draft with the submitted title remains",
     "runs":[{"build":"rev-A","run_id":"baseline-01","state":"fail","priority":"P1",
              "observed":"Saved appeared but the list was empty after reload",
              "evidence":"D1, recorded list counts 0 then 1 then 0",
              "next":"Trace the save handler and add a reload test"}]},
    {"id":"D2","area":"accessibility","mode":"web","critical":false,
     "setup":"Test editor, keyboard only","task":"Dismiss dialog with Escape",
     "expected":"Focus returns to the opener","runs":[]}
  ]
}
```

Expand this partial example. Never reuse illustrative observations.

- Set scope, unique final build fingerprint and actual required targets from web, native, api, cli. Use separate cases for each required client, device and persona. The matching mode must reflect real execution. Use suite and review for indirect tests. For each target include a critical workflow in its own mode. Do not remove a target because the driver is missing.
- Populate inventory before testing. Map each distinct screen, command, integration or user promise to case IDs. Use [] for an uncovered surface. Every case must appear in the map. Missing mappings prevent a pass. For older ledgers add this map before checking.
- Plan each area or explain its absence in exclusions. Areas are workflow, ux, accessibility, security, data, resilience, performance, ai and release. Do not exclude blocked areas. Each GUI target requires hands-on ux and accessibility cases in its own mode. Add distinct cases where the same feature needs multiple checks.
- Keep task, setup including persona and platform, expected result and critical flag stable. A pending case has no run for the current build. Append observations chronologically. Use pass, fail, flaky or blocked. Include build, unique run_id per attempt for that case, observed and a redacted evidence reference or specific result. A blocked run needs the obstacle and next step. A failure or flaky run needs priority P0 through P3 and next action. Link issue IDs to detailed work orders in the accompanying report.
- On any change update the build fingerprint. Old passes no longer count. For a formerly failed or flaky case, obtain two consecutive clean passes on the final build using independent setup, distinct run_id values and separate evidence references, then include resolution on the last one. Retain the original evidence. A copied run is invalid. Explain the demonstrated cause, correction and new regression coverage. Without these the gate treats a green retry as flaky. Never fabricate the second run.
- HOLD applies to unresolved P0 or P1 and failing or unstable critical cases. INCOMPLETE covers gaps, missing evidence of target workflows, pending, blocked or other unstable checks. REVIEW covers remaining noncritical failures. PASS FOR PLANNED SCOPE requires passing cases across the declared scope. Exit codes are 0 for pass, 1 for other decisions and 2 for bad input. Inspect stderr before claiming a report exists. Block a release for material missing coverage even if the helper cannot detect it.
- Checkpoint after each significant pass. For a new release keep case definitions and meaningful regression history, verify changed requirements and update the surface inventory. Never treat a copied historical report as fresh evidence.

## Full and release runs

A full run starts from a product map, written by the agent after discovery. Keep a private copy of the baseline and all original observations. Set QA to the helper's absolute path. Use fresh filenames for generated outputs. On Windows use the installed Python launcher and UTF-8 output.

```sh
python3 "$QA" plan product.json > cases.json
# Fill expectations, run the actual tests, then append the results.
python3 "$QA" check cases.json --full > report.md
```

The following single surface illustrates the format. Add every supported combination of screen, client and role. Use stable unique IDs with letters, digits, hyphens or underscores. Choose web, native, api or cli for target. Give each client and role at least one full journey. Include nested panels, non-UI interfaces and dependent services as relevant.

```json
{
  "scope": "Test workspace, synthetic inventory",
  "build": "candidate-01",
  "surfaces": [
    {
      "id": "assistant_desktop",
      "screen": "Ask about inventory",
      "target": "web",
      "client": "Chromium desktop",
      "role": "Test store manager",
      "actions": ["New chat", "Send", "Stop", "Retry", "Reopen thread"],
      "states": ["Empty", "Streaming", "Completed", "Timed out"],
      "journeys": ["Ask about known stock, change the store, then reopen the answer"],
      "features": ["accounts", "api", "chat", "stream", "history", "retrieval"]
    }
  ]
}
```

- List every meaningful action and its states. Include at least one observable action and state per surface. A read-only screen can have a reading or navigation task. Each listed action and state gets its own case. Add cases for invalid input, transitions, values, variants, accessibility and risk boundaries beyond these minimums.
- Choose features from accounts, storage, api, chat, stream, history, retrieval, tools and voice. Include each wherever relevant. For different tools, roles and data connections use distinct surfaces or extra cases. Stream and history imply chat. If there is no AI, include top-level no_ai with the discovery evidence. Never omit a feature to avoid a missing prerequisite.
- Each generated case has an empty expected field. Replace it with a testable outcome based on the contract or a labelled fixture before attempting the test. Keep the generated IDs, tasks, proof categories, roles, modes and inventory links intact. Add new discoveries at the end of the corresponding list. Generate a separate expanded plan, then merge unchanged cases and their histories. Preserve all failures. Never regenerate over the working ledger.
- For every passing case record a distinct run_id, build, state, method, observed result and redacted evidence. Web and native passes require interaction set to automated, the actual driver and surface_evidence identifying a redacted screenshot, trace step or detailed observation. Screen checks need visual_review. Action and journey cases need steps.
- Record independent_check for journey outcomes, storage, API, account, security and all AI cases. Compare the actual downstream result with a second source. For AI also record provider as live, sandbox or replay. The live case requires provider live and the actual model. A test double can verify recovery but cannot stand in for the live provider. Use blocked with observed and next when proof cannot be obtained.
- The helper reconstructs the minimum set from the supplied surfaces. It flags changed or missing cases and checks evidence fields. It cannot observe the app or validate the truth of an entry. Compare the plan against real screens and source discovery again before the decision. Never use a focused package check as an application verdict.

## Bring in executed cases

Use a separate plan for discovery. For execution, match test IDs to cases with independent expected values set before the run. Use the identical build ID. Keep discovery output separate. Do not import untrusted files. Run the following in the private workspace with fresh output names.

~~~sh
node "$RUN" run plan.json evidence-01
python3 "$QA" reconcile cases.json --results evidence-01/results.json > reviewed-01.json
python3 "$QA" check reviewed-01.json --full --evidence evidence-01 > decision-01.md
~~~

Reconcile even after exit 1 if the execution report exists. Inspect input errors before using redirected output. Import compares per-case checkpoints, build and driver type. Append to the most recent reviewed ledger. Never reuse a run ID. Prior failures stay in history. The default failed priority is provisional P1. Triage severity against impact. Verify independent checks, add specific steps, review screenshots, record actual provider and model from corroborating evidence, and document repairs before deciding. The importer deliberately leaves missing human or agent observations blank. The host must run computer-use cases and append the actual outcomes separately. Keep unresolved tasks blocked. Cross-check every discovered control and queue item against the final ledger.

## Evidence verification

A full check accepts a pass only when it can verify it. Give the directory that holds the runner output with --evidence. Use a parent directory when there are several runs. A pass counts as runner-verified when its evidence names that case's checkpoint inside the directory, the checkpoint and results file match the hashes in the run's manifest.json, the build and run ID agree with the ledger, and a web or native case also names a screenshot from the same manifest. Editing a checkpoint, borrowing another case's file or reusing a run from another build makes the pass unverified.

A pass observed by the host or a person, such as a computer-use case, cannot have a runner checkpoint. Record it with a method that starts with manual, the observation and a named reviewer. It is counted as manually attested and limits the decision to REVIEW. Any other pass is reported as unverified and the decision is INCOMPLETE. Without --evidence a full check treats every pass that is not attested as unverified. The report footer gives the three counts. These checks stop typed-in results. They cannot prove that a determined person did not fabricate a whole run directory, so review the screenshots.
