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

// Without a saved selection the language server enables only its default languages (Secrets and Python).
// Tests run against an isolated SonarLint user home that enables every standalone language.
const ENABLED_LANGUAGES = [
  'AZURERESOURCEMANAGER', 'C', 'CLOUDFORMATION', 'CPP', 'CS', 'CSS', 'DOCKER', 'GO', 'HTML', 'IPYTHON', 'JAVA', 'JS',
  'JSON', 'KUBERNETES', 'PHP', 'PYTHON', 'SECRETS', 'TERRAFORM', 'TS', 'XML', 'YAML'
];

function createSonarLintUserHome(): string {
  const sonarLintUserHome = fs.mkdtempSync(path.join(os.tmpdir(), 'sonarlint-user-home-'));
  fs.writeFileSync(path.join(sonarLintUserHome, 'enabled-languages.json'), JSON.stringify(ENABLED_LANGUAGES), 'utf8');
  return sonarLintUserHome;
}

function removeSonarLintUserHome(sonarLintUserHome: string) {
  try {
    fs.rmSync(sonarLintUserHome, { recursive: true, force: true });
  } catch (e) {
    console.warn(`Could not delete ${sonarLintUserHome}`, e);
  }
}

async function main() {
  let extensionsDir = '';
  let sonarLintUserHome = '';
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

    const vsix = fs.readdirSync('..').find(fn => fn.endsWith('.vsix'));
    
    if (!vsix) {
      throw new Error('No vsix file found in the parent directory');
    }
    
    // Use cp.spawn / cp.exec for custom setup
    cp.spawnSync(cliPath, [`--extensions-dir=${extensionsDir}`, '--install-extension', '../' + vsix], {
      encoding: 'utf-8',
      stdio: 'inherit'
    });

    const testErrors = [];
    sonarLintUserHome = createSonarLintUserHome();
    const extensionTestsEnv = { SONARLINT_USER_HOME: sonarLintUserHome };

    const runTestSuite = async (suiteDir: string, workspaceDir?: string) => {
      const launchArgs = [`--user-data-dir=${userDataDir}`, `--extensions-dir=${extensionsDir}`];
      if (workspaceDir) {
        launchArgs.unshift(path.resolve(__dirname, `../../samples/${workspaceDir}`));
      }
      try {
        await runTests({
          // Use the specified `code` executable
          vscodeExecutablePath,
          extensionDevelopmentPath,
          extensionTestsPath: path.resolve(__dirname, suiteDir),
          launchArgs,
          extensionTestsEnv
        });
      } catch (testError) {
        testErrors.push(testError);
      }
    };

    // run the integration tests
    await runTestSuite('./suite');
    await runTestSuite('./helmSuite', 'workspace-helm.code-workspace');
    await runTestSuite('./secretsSuite', 'workspace-secrets.code-workspace');
    await runTestSuite('./pythonSuite', 'workspace-python.code-workspace');
    await runTestSuite('./cfamilySuite', 'workspace-cfamily.code-workspace');

    ['redhat.java', 'vscjava.vscode-maven'].forEach(requiredExtensionId => {
      cp.spawnSync(cliPath, [`--extensions-dir=${extensionsDir}`, '--install-extension', requiredExtensionId], {
        encoding: 'utf-8',
        stdio: 'inherit'
      });
    });
    await runTestSuite('./javaSuite', 'workspace-java.code-workspace');
    await runTestSuite('./csharpsuite', 'workspace-csharp.code-workspace');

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
    if (sonarLintUserHome !== '') {
      removeSonarLintUserHome(sonarLintUserHome);
    }
    process.exit(exitCode);
  }
}

main();
