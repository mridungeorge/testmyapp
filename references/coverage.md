# Derive coverage from the product

## Reconcile four views

- Read product requirements, examples, onboarding, help, pricing, visible calls to action and release notes. Extract specific claims with sources.
- Inspect entry points in code, client routes, desktop menus, CLI flags, deep links, scheduled work, server handlers, configuration, migrations and integrations. Use the actual stack. Identify disabled or test-only features.
- Walk the visible app as each available persona. Include menus nested inside rows, modals, settings, exports, secondary tabs and context actions. Compare with the source inventory. Record unreachable screens and unfinished connections.
- Compare with existing tests, historic regressions and available sanitised support reports. Distinguish a test that executes a function from one that checks a business result. Record mocked boundaries.

Create a table of surface, user goal, source, persona, data prerequisite, trigger, expected observable result, side effect, case IDs and exclusions. Keep denominators for surfaces and cases separate. Reconcile the table again before reporting. A surfaced action with no test remains a gap.

## Choose tests

Prioritise flows whose failure loses data, money or trust, blocks activation or prevents the core task. Cover every distinct critical role and transition. For lower-risk combinations, select representative pairs of device, state and role. Describe unsampled combinations. Do not multiply cosmetic differences into hundreds of passes.

| Situation | Exercise | Prove |
| --- | --- | --- |
| First use | Open fresh, onboard, decline optional permission, return | A new user can reach the first useful result |
| Main task | Create, find, edit, save, reopen, cancel a second edit | Exactly one durable result with correct values |
| Collaboration | Submit, review under an assigned second test role, approve or return in a sandbox | Both users see the intended state and history |
| Boundaries | Empty, whitespace, zero, limits, decimals, Unicode, duplicates, long names, local date rollovers | Validation is helpful, consistent and preserves good input |
| Interruption | Back, refresh, close, relaunch, offline, delayed response, failed write then retry | No silent loss, duplicate work or false success |
| Concurrency | Two disposable sessions edit the same fixture, double-submit, retry a test job | Conflict behaviour and counts match the contract |
| Discovery | Search, filter, sort, paginate, clear filters, open a saved link | Selection survives navigation and totals match underlying rows |
| Data movement | Import valid and invalid rows, export and reopen a safe fixture | Row counts, precision, scope, encoding and errors reconcile |
| Lifecycle | Sign out, resume, change preferences, archive and recover synthetic records | Correct state after restart with no stale user data |
| Release | Clean start, upgrade from a disposable old fixture, run build and documented restart | Configuration, compatibility, recovery and diagnostics work |

For each workflow ask what happens immediately before and after it, who can finish it, what happens when it fails halfway and how a user knows it succeeded. Mark a documented promise missing if no working path fulfils it. With incomplete specifications, label assumptions and product ideas, show their impact, and avoid implementing speculative features.

## Example

For a stock transfer, seed two test stores with 12 and 3 units. Transfer 2. If receipt is required, verify in-transit state before receipt. After receipt expect 10 and 5 units, a shared reference and 15 units overall. Retry the same submission in a sandbox. Reopen both views and compare with an independent record. A successful toast with unchanged stock fails. If there is no receiving user, leave receipt blocked. Apply this pattern to the actual domain.
