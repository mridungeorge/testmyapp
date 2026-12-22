# Coverage ledger and decision

Use Python 3.9+ with no extra libraries. Resolve QA to the absolute path of scripts/qa.py beside this skill. Work in a private run directory. Use a distinct filename for each saved report. Keep the ledger between fixes and append results. Never overwrite the ledger with report output.

```sh
python3 "$QA" init cases.json
# Populate the ledger from the app inventory and observed results.
python3 "$QA" check cases.json > report.md
```

The helper checks records and renders Markdown. The agent runs the app and tests, fills the records and reviews the evidence. The helper cannot tell whether observations are true or all surfaces were discovered. If Python or helper access is unavailable use the same fields and rules in a table.

## Example extract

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
