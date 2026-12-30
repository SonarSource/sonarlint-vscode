---
title: Testing guidelines
description: Which test level to choose, which harnesses and fixtures to use, what to fake, and how to run tests.
---

# Testing guidelines

## Choose a test level

1. **Integration test (default)**, in `tests/integration/`. Use it for any behaviour of the extension, pure logic included:
   these tests run inside a real VS Code, and there is no separate unit test runner for `src/`.
2. **E2E test (exception)**, in `tests/e2e/`. Use it only when the behaviour needs the packaged VSIX, another installed
   extension (such as Java), a real SonarQube Cloud, or a check across VS Code versions. These tests are slow and depend on the network.
3. **Build script test**, with `node:test`, next to the script in `build-sonarlint/`. Only for packaging scripts. Add a new
   test file to the `test-build` script in `package.json`, otherwise it does not run.

Test through the entry point production code uses (a command, a service method, a rendered webview), not internal helpers.

## Harnesses and fixtures

Integration tests:

- `tests/runTest.ts` starts VS Code on `tests/samples/samples.code-workspace`, with other extensions disabled and the
  settings of `tests/userdir/User/settings.json`.
- `tests/index.ts` runs Mocha with the `tdd` UI (`suite`, `test`) on `tests/integration/**/*.test.ts`.
- `tests/globalsetup.ts` activates the extension, and so starts the language server, before each test.
- `tests/samples/`: workspace folders and source files to open. Tests rely on the order of the folders in the workspace file.
- `tests/commons.ts` and `tests/testutil.ts`: shared timeouts, sample location and quick pick helpers.
- Webviews: assert on the HTML returned by a render function, as in `tests/integration/pluginStatusPanel.test.ts`. When the
  page script or styling matters, render it in a real panel, as in
  `tests/integration/aiAgentsConfiguration/aiAgentsConfigurationWebview.test.ts`.

E2E tests:

- `tests/e2e/src/test/runTest.ts` installs the VSIX and launches each suite. A new suite must be added there.
- `tests/e2e/src/test/common/util.ts`: activation, log dump, and waiting for diagnostics with a timeout.
- `tests/e2e/samples/`: sample workspaces.

## Fake vs real

Keep real: VS Code and its API, the workspace and settings, files (use a temporary directory), webviews, and the language
server when the behaviour under test is analysis. Assert real analysis only with analyzers declared in `jarDependencies` in
`package.json`; the others are downloaded on demand. `tests/integration/extension.test.ts` is the example.

Fake what is outside the extension or needs a user:

- A SonarQube Server or Cloud answer: there is no fake server, so pass a fake `SonarLintExtendedLanguageClient` to the
  service under test, as in `tests/integration/connectionsetup.test.ts`. Fake only at this protocol boundary.
- Installed tools such as the SonarQube CLI: do not depend on what the machine has; make the fake client report the state, as
  in `tests/integration/aiAgentsConfiguration/cliSetup.test.ts`.
- Prompts, terminals, external URLs, platform and environment values: stub them with `sinon`.
- Secret storage, workspace state and `ExtensionContext`: pass a small object.

Restore stubs in `teardown` with `sinon.restore()`, and reset the settings a test writes.

## Avoid

- Stubbing internal modules or singletons (for example `aiAgentUtils` or `BindingService.instance`) to isolate a class. Pass
  the dependency in, or fake the boundary behind it. Some existing tests do this; do not copy them.
- An E2E test for behaviour an integration test can cover.
- Fixed `sleep` calls: poll for the expected state and give the wait a timeout.
- Relying on the Mocha retries of `tests/index.ts` to make a flaky test pass.
- Integration tests that depend on a remote server.
- Hard-coded path separators: integration tests also run on Windows.

## Run

Run `npm run prepare` once to download the JARs. There is no command line filter: to run one test, temporarily change its
`test` or `suite` to `test.only` or `suite.only`, then:

```bash
npm test              # builds, then runs the integration tests; headless Linux: xvfb-run -a npm test
```

Remove `.only` before committing, as CI does not reject it. The run also rewrites `main` in `package.json`: undo that
change (and the dropped final newline) without discarding your own edits to the file.

Build script tests run without VS Code: `npm run test-build`.

E2E tests: `./run-e2e.sh`, which needs Maven, and for the connected mode suite a token in `SONARCLOUD_IT_TOKEN` (see
`tests/e2e/README.md`). There is no suite selector: `.only` narrows its own suite, and the other suites still run.
