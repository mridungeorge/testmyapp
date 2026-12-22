# Design, usability and AI-generated filler

Assess the product against its users and design system. A common pattern alone is weak evidence. Review screenshots at actual size and match them to observed interaction. Prioritise comprehension, trust, effort and completion. Never claim to detect AI authorship.

## Audit the rendered experience

- For web, sample narrow phone, tablet, laptop and wide screens such as 360, 768, 1366 and 1920 CSS pixels. Check 320 CSS pixel reflow where applicable, zoom, long text, keyboard overlays and just either side of important breakpoints. For desktop include minimum window and display scaling. Record measured sizes separately from intended sizes.
- Inspect first use, empty, typical, dense, loading, partial, error, recovery, success, disabled, hover, selected, focus and confirmation states. Use dark mode, reduced motion, localisation and right-to-left where supported. Look for clipped dialogs, horizontal drift, charts without units, scroll traps, jumping content, low contrast and hidden actions.
- Complete the main task by keyboard alone. Check logical ordering, visible unobscured focus, escape, return focus, skip navigation, labels, errors, live status, headings and meaningful alternatives. Check target spacing, accessible sign-in and alternatives to dragging. Use an available screen reader for a real task or mark it unverified. Inspect native accessibility settings where relevant.
- Run axe-core or the project's accessibility suite in important interactive states where available. Triage incomplete findings manually. Use WCAG 2.2 AA as a web review baseline, accounting for exceptions. Check ordinary text contrast of 4.5 to 1, large text and qualifying UI boundaries of 3 to 1, and minimum target size of 24 by 24 CSS pixels or qualifying spacing or exceptions. Measure before assigning a failure. Avoid compliance claims.

## Look for generic or unfinished work

| Signal | What to verify | Better response |
| --- | --- | --- |
| Repeated identical cards, excessive badges, ornamental gradients or decoration | Can a user find the next important action and compare content quickly? | Rebalance hierarchy or use a task-appropriate list, table or editor |
| Vague hero, inflated copy, duplicated helper text, generic AI sparkle labels | Can a new user predict the outcome, limits and cost? | Use concrete verbs, real examples, units and boundaries |
| Sample testimonials, inflated metrics, stale demo records, misleading logos | Can each claim be traced to verified content or an explicit demo? | Remove or label unsupported content. Never invent replacements |
| Success with no result, clickable-looking decoration, dead links, empty menus | Activate each affordance and confirm its real effect after refresh | Connect the action, explain unavailability or remove the false promise |
| Placeholder charts, canned AI answers or suspiciously unchanging totals | Change one known input and reconcile the output independently | Wire the actual data and expose empty or failed states honestly |
| Conflicting icons, spacing, typography, radius, tone or platform behaviour | Compare related controls and the existing brand system | Reuse appropriate components and tokens. Preserve deliberate identity |
| Boilerplate code, duplicated helpers, silenced errors or fake passing tests | Trace production paths and check if assertions can catch a regression | Fix demonstrated behaviour first. Keep speculative cleanup separate |

For every recommendation identify the exact screen, state and user affected, provide evidence, state the consequence, propose the smallest improvement and define an observable acceptance test. In fix mode compare before and after under the same conditions. Preserve working features, keyboard use and brand decisions. Avoid a generic redesign.
