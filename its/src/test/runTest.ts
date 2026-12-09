/* --------------------------------------------------------------------------------------------
 * SonarLint for VisualStudio Code
 * Copyright (C) SonarSource Sàrl
 * sonarlint@sonarsource.com
 * Licensed under the LGPLv3 License. See LICENSE.txt in the project root for license information.
 * ------------------------------------------------------------------------------------------ */
import * as cp from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';

import { downloadAndUnzipVSCode, resolveCliPathFromVSCodeExecutablePath, runTests } from '@vscode/test-electron';

const XVFB_DISPLAY = ':10';

// Without a saved selection the language server enables only its default languages (Secrets and Python).
// Tests run against a user profile whose settings enable every standalone language.
const ENABLED_LANGUAGES = [
  'AZURERESOURCEMANAGER', 'C', 'CLOUDFORMATION', 'CPP', 'CS', 'CSS', 'DOCKER', 'GO', 'HTML', 'IPYTHON', 'JAVA', 'JS',
  'JSON', 'KUBERNETES', 'PHP', 'PYTHON', 'SECRETS', 'TERRAFORM', 'TS', 'XML', 'YAML'
];

function enableAllStandaloneLanguages(userDataDir: string) {
  const settingsFile = path.join(userDataDir, 'User', 'settings.json');
  const settings = fs.existsSync(settingsFile) ? JSON.parse(fs.readFileSync(settingsFile, 'utf8')) : {};
  fs.mkdirSync(path.dirname(settingsFile), { recursive: true });
  fs.writeFileSync(
    settingsFile,
    JSON.stringify({ ...settings, 'sonarlint.standaloneEnabledLanguages': ENABLED_LANGUAGES }, null, 2),
    'utf8'
  );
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
    enableAllStandaloneLanguages(userDataDir);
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
          launchArgs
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
    process.exit(exitCode);
  }
}

main();
