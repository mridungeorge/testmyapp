# Optional local browser runner

For a disposable web app without an adequate suite use scripts/journeys.spec.cjs. It registers real Playwright tests from an agent-authored JSON plan. Use approved automation tools only. If a project already has a capable suite, extend that instead.

## Prepare

- Use a safe, isolated test server with a separate database, synthetic data, same-origin assets and no real integrations. Verify the backend separately. A localhost frontend can still change production data. Request routing is a precaution, never a sandbox.
- Use a compatible local Node environment with Playwright Test, a browser and the playwright/test entry point. Use a clean private run directory and a trusted configuration with no project hooks. Copy the spec into that directory, or use the corresponding project test import if needed. Never put logins, secrets or personal data into the plan. Use real browser controls to discover actual names first.
- Set the exact bare origin and write journeys.json beside the spec. Choose fresh, unique synthetic values per test. Match each case ID to a web case in the ledger. The following is illustrative.

```json
{
  "origin":"http://127.0.0.1:3000",
  "cases":[
    {"id":"W1","path":"/drafts","width":1366,"height":768,
     "steps":[["click","button","New draft"],["fill","label","Title","QA-27"],
              ["click","button","Save draft"],["visible","text","Saved"],
              ["reload"],["count","text","QA-27","1"],["visible","text","QA-27"]]},
    {"id":"W2","path":"/drafts","width":360,"height":800,
     "steps":[["visible","heading","Drafts"],["capture"],["fits"]]}
  ]
}
```

## Execute

From the private run directory use the locally installed Playwright CLI or package script. List tests first. Run only when the target, actions and isolation have been checked.

```sh
playwright test journeys.spec.cjs --list
playwright test journeys.spec.cjs --workers=1 --retries=0 --reporter=list
```

Each case gets an isolated browser context. Backend fixtures still need isolation. The adapter blocks service workers, other origins and WebSockets on supported versions. It fails on blocked requests and uncaught page errors. Use a proper project harness for multi-origin, signed-in, offline, real-time or PWA behaviour. Do not weaken protections to make an unsuitable fixture pass.

Steps take an operation, selector type, exact name and optional value. Use button, link, textbox, heading, checkbox, combobox, tab, radio, menuitem, label, text or testid. Use fill, press, select, count and equals with a fourth string value. Use click, check, visible, hidden, focused and disabled without it. Use reload, back, capture and fits alone. Capture attaches a viewport screenshot to the test result, so use it only for safe synthetic screens and a compatible local reporter. Fits checks horizontal document overflow only. Inspect the rendered state separately. End with a positive assertion. Pair absence checks with proof the correct state actually loaded.

Test listing validates the plan only. Inspect actual output and evidence, record results in the ledger, investigate runner failures separately from product bugs, and rerun after repairs. Never label a listed, mocked or skipped test a real UI pass.

## Screen inventory and AI chat

On a safe synthetic page use the single step ["inventory"] after opening each panel or changing state. Inspect the controls attachment using a compatible local reporter. Compare the observed labels, roles and disabled states against the product map. This DOM sample can miss invisible, virtualised, embedded, canvas and custom controls. Check the rendered screen separately. Labels can contain user content. Never enable these attachments on private screens. A control list alone is not an interaction test.

Use hover, uncheck, checked and enabled with a selector and name. Use contains for partial visible text and value for a field value, each with a fourth string. Use reply with the test ID shared only by assistant replies, exact total turn count as a string and the exact expected reply text for deterministic fixtures. Use the project harness and an independent fact evaluator for natural variations. Run in a fresh thread, check completion and independently validate the whole answer. Adapt the following steps to the actual fixture and labels.

```json
[
  ["inventory"],
  ["fill","label","Message","How many units of sample A are available at North?"],
  ["click","button","Send"],
  ["reply","testid","assistant-turn","1","12 units"],
  ["equals","testid","chat-status","Complete"],
  ["fill","label","Message","And at South?"],
  ["click","button","Send"],
  ["reply","testid","assistant-turn","2","3 units"],
  ["equals","testid","chat-status","Complete"]
]
```

Use independent fixture facts and robust numeric checks in the project suite. Substring assertions alone cannot decide factual accuracy. Prefer the project harness for authenticated chat, streaming over WebSockets, complex output or provider timing beyond this adapter. Record actual model participation separately. Keep screenshots and inventories private.
