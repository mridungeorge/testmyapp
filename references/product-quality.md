# Design, usability and AI-generated filler

Assess the product against its users and design system. A common pattern alone is weak evidence. Review screenshots at actual size and match them to observed interaction. Prioritise comprehension, trust, effort and completion. Never claim to detect AI authorship.

## Audit the rendered experience

- For web, sample narrow phone, tablet, laptop and wide screens such as 360, 768, 1366 and 1920 CSS pixels. Check 320 CSS pixel reflow where applicable, zoom, long text, keyboard overlays and just either side of important breakpoints. For desktop include minimum window and display scaling. Record measured sizes separately from intended sizes.
- Inspect first use, empty, typical, dense, loading, partial, error, recovery, success, disabled, hover, selected, focus and confirmation states. Use dark mode, reduced motion, localisation and right-to-left where supported. Look for clipped dialogs, horizontal drift, charts without units, scroll traps, jumping content, low contrast and hidden actions.
- Complete the main task by keyboard alone. Check logical ordering, visible unobscured focus, escape, return focus, skip navigation, labels, errors, live status, headings and meaningful alternatives. Check target spacing, accessible sign-in and alternatives to dragging. Use an available screen reader for a real task or mark it unverified. Inspect native accessibility settings where relevant.
- Run axe-core or the project's accessibility suite in important interactive states where available. Triage incomplete findings manually. Use WCAG 2.2 AA as a web review baseline, accounting for exceptions. Check ordinary text contrast of 4.5 to 1, large text and qualifying UI boundaries of 3 to 1, and minimum target size of 24 by 24 CSS pixels or qualifying spacing or exceptions. Measure before assigning a failure. Avoid compliance claims.

## Repair a generic AI look

Use this when the user asks for a redesign, an "unslop" or a fix for AI slop. The run audits by default. Edit only when the user has authorised fixes. Never claim to know who or what made a design.

1. **Measure.** Run ["audit","slop"] on each main screen at desktop and phone width, or read the explorer's finding. It looks for ten signs: purple or blue-to-pink gradients, gradient text, coloured glows, emoji used as icons, small tracked capitals, a badge above the headline, three matching icon cards, endless decorative motion, hype words and unsourced popularity claims. One or two signs are advice. Three or more on one screen fail the audit. A brand may use any of them on purpose, so ask before removing something that belongs to an established identity.
2. **Record what works.** Before any edit, run the full plan for every working journey and keep that directory. Add a snapshot step for each screen that must not change. Note links, fields, form names and handlers.
3. **Agree a direction.** State what the product does and for whom, two or three concrete words for its character, one accent colour with its job, and the one element on the screen that should stand out. Take these from the product and its existing brand. Show the findings and the direction, then wait for a yes unless the user has already said to go ahead.
4. **Repair in this order.** Spacing and grouping, then colour, icons, wording, type, layout, and motion last. Replace a sign with something specific to this product: its real screen, its own data, its own nouns. Taking decoration away and stopping there gives another template.
5. **Do not invent proof.** Ask for the source of customer counts, ratings, logos and quotes. Remove what has none, or leave a marked gap. Keep prices, legal text and consent wording exactly as they were.
6. **Prove nothing broke.** Give the new build a new name, run the same plan and then `node "$RUN" compare before-01 after-01 compare-01.json`. It fails if a case that passed now fails, is missing or had its check changed. Rerun the slop, names, overlap and clipped audits, axe and phone width. Show both screens side by side.

If the user has the Hallmark or Unslop skill installed, let it lead steps 3 and 4 and keep steps 1, 2, 5 and 6 here. Do not install either one without asking.

This section and the slop audit are this project's own wording and code. They were informed by [Hallmark](https://github.com/nutlope/hallmark) (MIT, Hallmark contributors) and [Unslop](https://github.com/heydamir/unslop) by Damir Sokolovsky, [@heydamir](https://x.com/heydamir) ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), signs selected, reworded and turned into measurements).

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
