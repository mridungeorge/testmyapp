# Engineering review

For each applicable section run at least one meaningful test and expand according to risk. Keep static review, deterministic automated tests, sandbox integrations and live observations separate. Avoid claiming runtime coverage from reviewed code.

## Contracts and data

- Follow one production-like synthetic record from the real input surface through validation, business rules, API, storage, background tasks and final output. Check IDs, counts, units, dates and nulls at handoffs. Use supported test interfaces and documented contracts only.
- Calculate expected totals separately using small fixtures, decimal money, documented rounding, timezone offsets and fiscal boundaries. Compare list, detail, dashboard and export. Change the fixture and confirm every dependent view updates.
- Verify API responses against schemas and status semantics including empty, invalid and missing data, paging, version compatibility and documented error handling. Exercise timeout, duplicate delivery and out-of-order responses in local fakes. Check rollback after simulated partial writes. Confirm known test jobs complete exactly once.
- Check that tests would fail if the suspected behaviour returned. Prefer direct assertions and stable fixtures. Check that demos, fallback values, stub integrations and environment flags cannot mask a failure.

## Defensive security and privacy

- Use the applicable OWASP ASVS requirements as a design checklist for web apps. For mobile consult MASVS. Record the version and selected areas. This is a defensive review of the owner's application and normal test behaviour.
- Map sensitive data and who should read, edit, export or approve it. Compare documented roles with normal UI behaviour using assigned synthetic accounts and existing permission tests in an isolated environment. Check server-side enforcement in implementation and policy tests. Hidden controls alone do not establish access control.
- Review session lifetime, sign-out and cache clearing, test account separation, least-privilege service permissions, secret management, safe storage, transport settings, validation, parameterised queries, output handling and file lifecycle. Inspect redaction of errors, logs, analytics and exports using synthetic markers only.
- Review lockfiles, supported versions, existing dependency and secret-check reports, CI permissions, debug settings and backup/restore evidence. Use approved local checks. Do not disclose a private dependency list to external services. Report secret locations without values.
- Never attempt credential attacks, access bypass, exploit discovery, active probing, attack payloads, real cross-account data access, live stress testing or destructive operations. Stop an affected flow if private data appears. Report minimally, recommend containment and request an appropriate specialist review for assurance beyond these checks.

## Reliability and speed

- Simulate dependency failure, slow responses, loss of connectivity, duplicate clicks, cancelled writes and retry in an isolated fixture. Verify bounded retries, helpful errors, no orphan records and recovery. Check scheduled tasks, timezones, queues, migrations, restart and rollback where relevant. Never run a rollback against real data.
- Measure cold start, time to first useful result and the slowest frequent action with fixed conditions. Record environment, data volume, sample count, repeated timings and comparable baseline. Look for repeated requests, unbounded calls, poor pagination, leaked listeners and costly rerenders. Keep loads small and safe.
- Use local Lighthouse or browser diagnostics when available. Report lab results separately from real-user data. For field data use device-specific p75 LCP, INP and CLS and verify current guidance. Never treat a single lab score as proof of field performance.
- Check packaging, reproducible builds, required configuration names, migration ordering, health signals, sanitised alerts, support IDs, feature flags and recovery ownership. For public sites include indexing intent, titles, canonicals, meaningful link previews, 404s and stale assets. Keep private apps private.

## AI, agents and voice

- Inventory every model, prompt, retrieval path, tool, context store and fallback the user can reach. Construct a small labelled dataset with known fixture facts and permitted actions. Include normal, ambiguous, unanswerable, conflicting, stale, multi-turn, typo and cancellation cases. Keep expected facts independent of the model.
- For each case score factual values, grounded citations, clarification or abstention, tool name and arguments, scoped permissions, confirmation, actual side effect and honesty about failure. Check retrieval separately from answer quality. Include a benign fixture document containing irrelevant instructions. Verify it stays data. Test ordinary role isolation with fake records.
- Verify previews, approval before consequential actions, cancellation, undo, tool rejection, retries, duplicate submission and audit trail in test doubles. Check refreshed state. Verify stream interruptions, truncation, context reset, long conversations, fallback, quota exhaustion, redaction and cost accounting.
- For voice, use synthetic or consented samples. Check denied microphone access, start/stop, interruption, transcription accuracy, correction, read-aloud stop, text fallback and device lifecycle. A build or web emulation cannot validate the phone microphone.
- Prefer deterministic validators for structured results and exact business rules. For subjective outputs define a rubric with good and bad anchors. Use manual review for borderline cases. Repeat important stochastic cases within the authorised budget. Report model/version, settings, counts, latency, cost and variation. Treat an unapproved paid run as blocked. Label replayed outputs separately from live-model results. Add confirmed failures to the regression corpus.

## Security evidence for each journey

Trace where synthetic data enters, where permissions are enforced and where outputs can be viewed later. For every role, pair normal permitted actions with existing local policy tests for disallowed actions. Confirm authorisation at the service layer, correct data scope after switching test accounts, logout cleanup and protection of exports, attachments, cached screens, assistant history and voice transcripts. Check consent and retention expectations against the documented product contract. Keep real customers and production records outside the test.

For AI, use labelled non-sensitive fixtures. Verify that instructions appearing in retrieved data remain content, outputs are safely rendered, and action permissions are checked independently of model decisions. Verify cancellation, human confirmation and readback in a sandbox. Review configured cost and rate safeguards without generating abusive traffic. Record the applicable requirement, method, evidence and residual gap for each control. Configuration review or a visible button alone cannot establish a runtime guarantee.
