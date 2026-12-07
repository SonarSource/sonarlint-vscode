/* --------------------------------------------------------------------------------------------
 * SonarLint for VisualStudio Code
 * Copyright (C) SonarSource Sàrl
 * sonarlint@sonarsource.com
 * Licensed under the LGPLv3 License. See LICENSE.txt in the project root for license information.
 * ------------------------------------------------------------------------------------------ */
import * as assert from 'node:assert';

// You can import and use all API from the 'vscode' module
// as well as import your extension to test it
import * as vscode from 'vscode';

import { dumpLogOutput, SETUP_TEARDOWN_HOOK_TIMEOUT } from '../common/util';

suite('Extension Test Suite', () => {

  suiteSetup(function () {
    this.timeout(30 * 1000);
    vscode.window.showInformationMessage('Start all tests.');
  });

  teardown(function () {
    this.timeout(SETUP_TEARDOWN_HOOK_TIMEOUT);
    dumpLogOutput();
  });

  test('Extension should be present', () => {
    assert.ok(vscode.extensions.getExtension('sonarsource.sonarlint-vscode'));
  });
});
