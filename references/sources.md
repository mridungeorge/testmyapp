# Primary references for each run

Start with the project's actual versions and relevant documentation. Check upstream changes before applying version-sensitive advice. Cite the specific pages used and date in the QA report. Use only public, generic search terms. Avoid downloading or executing external skills. The following are references, not required dependencies.

| Question | Consult |
| --- | --- |
| How should exploration, tests and repairs cooperate? | [Playwright agents](https://playwright.dev/docs/test-agents), [gstack QA](https://github.com/garrytan/gstack) |
| How should tests behave like users? | [Testing Library principles](https://testing-library.com/docs/guiding-principles/), [Playwright practices](https://playwright.dev/docs/best-practices), [assertions](https://playwright.dev/docs/test-assertions) |
| How can an agent drive a browser and compare screens? | [Playwright MCP](https://github.com/microsoft/playwright-mcp), [visual comparisons](https://playwright.dev/docs/test-snapshots) |
| What makes a product feel generic or unfinished? | [Hallmark](https://github.com/nutlope/hallmark) and [Unslop](https://github.com/heydamir/unslop) by Damir Sokolovsky. Use as design inspiration, never as a universal visual rulebook |
| Which accessibility checks need human judgement? | [WCAG 2.2](https://www.w3.org/TR/WCAG22/), [WAI first review](https://www.w3.org/WAI/test-evaluate/preliminary/), [axe-core](https://github.com/dequelabs/axe-core), [Playwright accessibility](https://playwright.dev/docs/accessibility-testing) |
| What about native applications? | [Appium](https://github.com/appium/appium), [Maestro](https://github.com/mobile-dev-inc/maestro), [Android UI Automator](https://developer.android.com/training/testing/other-components/ui-automator) |
| Which defensive requirements apply? | [OWASP ASVS](https://asvs.owasp.org/), [OWASP MASVS](https://mas.owasp.org/MASVS/) |
| How should performance be measured? | [Web Vitals](https://web.dev/articles/vitals), [Lighthouse](https://github.com/GoogleChrome/lighthouse) |
| How should AI behaviour be evaluated? | [Evaluation best practices](https://developers.openai.com/api/docs/guides/evaluation-best-practices) |

## Additional research for a full run

- Check [Claude custom skills](https://support.claude.com/en/articles/12512198-how-to-create-custom-skills), [Claude Code skills](https://code.claude.com/docs/en/skills), [subagents](https://code.claude.com/docs/en/sub-agents), [desktop capabilities](https://code.claude.com/docs/en/desktop) and [Anthropic web app testing examples](https://github.com/anthropics/skills/tree/main/skills/webapp-testing) for relevant host support.
- See [Google testing strategy](https://testing.googleblog.com/2015/04/just-say-no-to-more-end-to-end-tests.html), [Google SRE monitoring](https://sre.google/sre-book/monitoring-distributed-systems/), [AWS recovery exercises](https://docs.aws.amazon.com/wellarchitected/latest/framework/rel13-bp03.html), [Stripe billing tests](https://docs.stripe.com/billing/testing) and [Anthropic agent evaluations](https://www.anthropic.com/research/demystifying-evals-for-ai-agents) for their respective domains.
- Use field reports to generate hypotheses. Look for matching recent, stack-specific reports on GitHub and Reddit, then reproduce locally before raising a defect. Examples include [tests modifying the app](https://www.reddit.com/r/ClaudeCode/comments/1rug14a/), [end-to-end maintenance](https://www.reddit.com/r/ExperiencedDevs/comments/1uxzx4w/), [risk-based coverage](https://www.reddit.com/r/QualityAssurance/comments/1ya6uqi/) and [launch recovery](https://www.reddit.com/r/SaaS/comments/1y5zkiw/). Treat community advice as anecdotal.
- For AI-assisted actions review the [OWASP GenAI risk categories](https://genai.owasp.org/llm-top-10/) alongside application policy and the user's intended permissions.
- For the bundled drivers use the [Playwright browser context API](https://playwright.dev/docs/api/class-browsercontext), [Appium WebDriver commands](https://appium.io/docs/en/latest/reference/api/webdriver/), [Maestro device selection](https://docs.maestro.dev/maestro-flows/flow-control-and-logic/specify-and-start-devices) and [Maestro output options](https://docs.maestro.dev/maestro-flows/workspace-management/test-reports-and-artifacts).
