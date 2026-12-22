# Contributing

Issues and pull requests are welcome.

1. Install Node 22 or newer and Python 3.9 or newer. Run `npm ci` and `npx playwright install chromium`.
2. Follow the working rules in [CLAUDE.md](CLAUDE.md). They apply to people and to coding agents alike: write the failing test first, keep safety defaults strict, and keep secrets out of plans and output.
3. Run the five commands listed there before you open a pull request. CI runs the same commands.
4. Describe what you changed, how you tested it, and what you could not verify.

Report security problems privately. See [SECURITY.md](SECURITY.md).
