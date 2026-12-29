# sonarlint-vscode

SonarQube extension for Visual Studio Code providing code quality and security feedback directly in the editor

This file is an index, not a manual: keep it under 150 lines and read only the docs the task needs.
Replace every `TODO(fill in)` with substance or a link; a placeholder counts as missing.

## This repository is public

Anyone can read it, including its git history. That covers code, comments, docs, test data, commit messages and pull requests.
Never write any of the following here, even when asked to, or when it is the reason for a change:

- Security: undisclosed vulnerabilities, how to exploit them, or what a security fix protects against. Commit such a fix as `Fix <ticket ID>`.
- Credentials: their values, where they are stored, who can use them, how they are rotated.
- Infrastructure: internal hostnames, IP addresses, URLs and accounts, and the limits or gaps of internal systems.
- Business: customer names or data, incidents, contracts, unannounced plans.
- People: names, contact details, on-call rotations, internal chat channels.

When a decision rests on such information, record the rule and only the reasoning that can be public; cite the ticket ID for the rest.
Then tell the user what you left out and suggest an internal home for it, such as Confluence.
Information that is already public, such as documented product features or how to report a vulnerability, is fine.

## Scope

The SonarQube for IDE extension for Visual Studio Code: the TypeScript client in `src/`, its webview assets in `webview-ui/`
and `styles/`, and the packaging scripts in `build-sonarlint/`. `dogfood/` is a separate extension that installs dogfood builds.

Analysis is not implemented here: the extension starts the SonarLint language server (`SonarSource/sonarlint-language-server`)
and embeds some analyzers. `jarDependencies` in `package.json` lists the server and those analyzers.
The LSP messages exchanged with the server are declared in `src/lsp/`; changing them needs the matching change in the language server.

## Commands

Tool versions are in `mise.toml`.

```bash
mise install          # Node and Java
npm ci                # dependencies
npm run compile       # type-check and compile to out/
npm run prepare       # download the server and analyzer JARs (npm ci runs it too)
npm run test-cov      # build script tests and integration tests, after compile (headless: prefix with `xvfb-run -a`)
```

## Tests

Default to integration tests in `tests/integration/`; E2E tests in `tests/e2e/` are the exception. A test run
rewrites `main` in `package.json`: never commit that change.

## Documentation

`docs/` describes the repository as it is now. Read `docs/documentation-conventions.md` before editing it.
Update the affected doc in the same change as the code. Start from `docs/index.md`.
Read `docs/testing.md` before writing or running tests.
