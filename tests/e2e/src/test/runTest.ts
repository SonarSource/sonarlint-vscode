/* --------------------------------------------------------------------------------------------
 * SonarLint for VisualStudio Code
 * Copyright (C) SonarSource Sàrl
 * sonarlint@sonarsource.com
 * Licensed under the LGPLv3 License. See LICENSE.txt in the project root for license information.
 * ------------------------------------------------------------------------------------------ */
import * as cp from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import { downloadAndUnzipVSCode, resolveCliPathFromVSCodeExecutablePath, runTests } from '@vscode/test-electron';

const XVFB_DISPLAY = ':10';

const STAGING_VMARGS = [
  '-Dsonarlint.internal.sonarcloud.url=https://sc-staging.io',
  '-Dsonarlint.internal.sonarcloud.api.url=https://api.sc-staging.io',
  '-Dsonarlint.internal.sonarcloud.websocket.url=wss://events-api.sc-staging.io/'
].join(' ');

/**
 * Creates an empty workspace, a fresh profile and a SonarLint user home, so that nothing synchronized by a previous run
 * or another IDE is reused. The profile declares a connection to SonarQube Cloud staging, and holds its token: it is
 * deleted when the process exits.
 */
function createConnectedModeEnvironment() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sonarlint-e2e-'));
  // A `finally` block would be skipped on interruption: test-electron exits the process itself on Ctrl+C
  process.on('exit', () => fs.rmSync(root, { recursive: true, force: true }));
  process.on('SIGTERM', () => process.exit(1));

  const workspaceDir = path.join(root, 'workspace');
  const userDataDir = path.join(root, 'userdata');
  fs.mkdirSync(workspaceDir);
  fs.mkdirSync(path.join(userDataDir, 'User'), { recursive: true });
  fs.writeFileSync(
    path.join(userDataDir, 'User', 'settings.json'),
    JSON.stringify({
      'sonarlint.ls.vmargs': STAGING_VMARGS,
      'sonarlint.disableTelemetry': true,
      'sonarlint.connectedMode.connections.sonarcloud': [
        {
          connectionId: 'token-to-migrate',
          organizationKey: 'sonarlint-it',
          region: 'EU',
          token: process.env['SONARCLOUD_IT_TOKEN']
        }
      ]
    })
  );

  return { workspaceDir, userDataDir, env: { SONARLINT_USER_HOME: path.join(root, 'sonarlint-home') } };
}

async function main() {
  let extensionsDir = '';
  let exitCode = 0;
  try {
    const xDisplay = process.env['DISPLAY'];
    if (xDisplay) {
      console.log(`Using DISPLAY=${xDisplay}`);
    } else {
      console.warn(`No DISPLAY env variable found, exporting DISPLAY=${XVFB_DISPLAY}`);
      process.env['DISPLAY'] = XVFB_DISPLAY;
    }

    const userDataDir = path.resolve(__dirname, '../../userdir');
    extensionsDir = fs.mkdtempSync(path.resolve(__dirname, '../../extdir-'));

    // The folder containing the Extension Manifest package.json
    // Passed to `--extensionDevelopmentPath`
    const extensionDevelopmentPath = path.resolve(__dirname, '../../');

    const vscodeVersion = process.env['VSCODE_VERSION'];
    const vscodeExecutablePath = await downloadAndUnzipVSCode(vscodeVersion);
    const cliPath = resolveCliPathFromVSCodeExecutablePath(vscodeExecutablePath);

    const vsix = fs.readdirSync('../..').find(fn => fn.endsWith('.vsix'));
    
    if (!vsix) {
      throw new Error('No vsix file found in the parent directory');
    }
    
    // Use cp.spawn / cp.exec for custom setup
    cp.spawnSync(cliPath, [`--extensions-dir=${extensionsDir}`, '--install-extension', '../../' + vsix], {
      encoding: 'utf-8',
      stdio: 'inherit'
    });

    const testErrors = [];

    const runTestSuite = async (
      suiteDir: string,
      workspacePath: string,
      userDataPath = userDataDir,
      extensionTestsEnv?: Record<string, string>
    ) => {
      try {
        await runTests({
          // Use the specified `code` executable
          vscodeExecutablePath,
          extensionDevelopmentPath,
          extensionTestsPath: path.resolve(__dirname, suiteDir),
          extensionTestsEnv,
          launchArgs: [
            workspacePath,
            `--user-data-dir=${userDataPath}`,
            `--extensions-dir=${extensionsDir}`,
            '--disable-workspace-trust',
            '--password-store=basic'
          ]
        });
      } catch (testError) {
        testErrors.push(testError);
      }
    };
    const sampleWorkspace = (name: string) => path.resolve(__dirname, `../../samples/${name}`);

    // run the E2E tests
    // Standalone suites only rely on analyzers that are still embedded (Java) or on no analyzer (CFamily configuration).
    // The ones relying on analyzers downloaded on demand are deferred until they can be served by a local mock server.
    // In connected mode, the analyzers come from the server.
    await runTestSuite('./cfamilySuite', sampleWorkspace('workspace-cfamily.code-workspace'));

    const connectedMode = createConnectedModeEnvironment();
    await runTestSuite('./connectedModeSuite', connectedMode.workspaceDir, connectedMode.userDataDir, connectedMode.env);

    ['redhat.java', 'vscjava.vscode-maven'].forEach(requiredExtensionId => {
      cp.spawnSync(cliPath, [`--extensions-dir=${extensionsDir}`, '--install-extension', requiredExtensionId], {
        encoding: 'utf-8',
        stdio: 'inherit'
      });
    });
    await runTestSuite('./javaSuite', sampleWorkspace('workspace-java.code-workspace'));

    if (testErrors.length > 0) {
      throw new Error('At least one test suite failed, please check logs above for actual failure.');
    }
  } catch (err) {
    console.error('Failed to run tests', err);
    exitCode = 1;
  } finally {
    if (extensionsDir !== '' && fs.existsSync(extensionsDir)) {
      try {
        fs.rmSync(extensionsDir, { recursive: true });
      } catch (e) {
        // NOP
      }
    }
    process.exit(exitCode);
  }
}

main();
