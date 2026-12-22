# Security

## Reporting a problem

Please report a vulnerability in the runner or the skill privately through GitHub: open the repository's **Security** tab and choose **Report a vulnerability**. Do not open a public issue for it. Include the version (`node scripts/run.cjs --version`), the plan or command that shows the problem with any secrets removed, and what you expected to happen.

Fixes are made on the latest release only.

## What the runner is built to protect

- It runs against loopback origins by default. A hosted test environment must be listed under `targets`, must carry a test label in its host name, and is read-only unless the plan sets `hostedWrites`.
- Credentials are read from environment variables named in the plan (`$env:NAME`). A plan that contains a typed password or authorization header is rejected. Screenshots and traces stop for a case once a secret has been typed.
- Requests to origins that the plan does not list are aborted.
- Secret findings are stored redacted. Only the first eight characters of a match are kept.
- The security checks are passive or use the plan's own test roles. They are not a penetration test and do not replace one.

## What it cannot protect

The runner cannot tell whether a backend that answers on a local address is connected to production data. Confirm that before allowing writes, and use the `app.forbiddenEnv` and `sandboxProbe` settings to make the check part of every run.
