/* --------------------------------------------------------------------------------------------
 * SonarLint for VisualStudio Code
 * Copyright (C) SonarSource Sàrl
 * sonarlint@sonarsource.com
 * Licensed under the LGPLv3 License. See LICENSE.txt in the project root for license information.
 * ------------------------------------------------------------------------------------------ */
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { downloadAndUnzipVSCode, runTests } from '@vscode/test-electron';

const STAGING_VMARGS = [
  '-Dsonarlint.internal.sonarcloud.url=https://sc-staging.io',
  '-Dsonarlint.internal.sonarcloud.api.url=https://api.sc-staging.io',
  '-Dsonarlint.internal.sonarcloud.websocket.url=wss://events-api.sc-staging.io/'
].join(' ');

/**
 * Runs the end-to-end tests in a VS Code instance of their own: an empty workspace and a fresh profile,
 * with the language server pointed at SonarQube Cloud staging.
 */
async function main() {
  process.env['DISPLAY'] ||= ':10';

  const extensionDevelopmentPath = path.resolve(__dirname, '../../');
  const packageJsonPath = path.resolve(extensionDevelopmentPath, 'package.json');
  const originalPackageJson = fs.readFileSync(packageJsonPath, 'utf8');

  const temporaryDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'sonarlint-e2e-'));
  const workspaceDirectory = path.join(temporaryDirectory, 'workspace');
  const userDataDirectory = path.join(temporaryDirectory, 'userdata');
  fs.mkdirSync(workspaceDirectory);
  fs.mkdirSync(path.join(userDataDirectory, 'User'), { recursive: true });
  fs.writeFileSync(
    path.join(userDataDirectory, 'User', 'settings.json'),
    JSON.stringify({ 'sonarlint.ls.vmargs': STAGING_VMARGS, 'sonarlint.disableTelemetry': true })
  );

  // Downloaded first, so that package.json is not left modified while waiting for it
  const vscodeExecutablePath = await downloadAndUnzipVSCode();

  // A `finally` block would be skipped on interruption: test-electron exits the process itself on Ctrl+C
  process.on('exit', () => {
    fs.writeFileSync(packageJsonPath, originalPackageJson);
    fs.rmSync(temporaryDirectory, { recursive: true, force: true });
  });
  process.on('SIGTERM', () => process.exit(1));

  // Run the compiled sources rather than the webpack bundle, so that the tests share the extension's modules
  fs.writeFileSync(
    packageJsonPath,
    JSON.stringify({ ...JSON.parse(originalPackageJson), main: 'out/src/extension' }, null, 2)
  );
  await runTests({
    vscodeExecutablePath,
    extensionDevelopmentPath,
    extensionTestsPath: path.resolve(__dirname, 'e2e/index'),
    // Start from an empty storage, so that nothing synchronized by a previous run or another IDE is reused
    extensionTestsEnv: { SONARLINT_USER_HOME: path.join(temporaryDirectory, 'sonarlint-home') },
    launchArgs: [
      workspaceDirectory,
      '--disable-extensions',
      '--disable-workspace-trust',
      `--user-data-dir=${userDataDirectory}`,
      '--password-store=basic'
    ]
  });
}

main().catch(error => {
  console.error('Failed to run end-to-end tests', error);
  process.exit(1);
});
