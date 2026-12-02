/* --------------------------------------------------------------------------------------------
 * SonarLint for VisualStudio Code
 * Copyright (C) SonarSource Sàrl
 * sonarlint@sonarsource.com
 * Licensed under the LGPLv3 License. See LICENSE.txt in the project root for license information.
 * ------------------------------------------------------------------------------------------ */
import * as assert from 'node:assert';
import * as path from 'node:path';

// You can import and use all API from the 'vscode' module
// as well as import your extension to test it
import * as vscode from 'vscode';

import { collectJavaLanguageServerLogs } from '../common/javaLogs';
import { activateAndShowOutput, dumpLogOutput, SETUP_TEARDOWN_HOOK_TIMEOUT, waitForSonarLintDiagnostics } from '../common/util';

// Same folder as the `--user-data-dir` passed to VS Code in runTest.ts
const USER_DATA_DIR = path.resolve(__dirname, '../../../userdir');
const sampleFolderLocation = '../../../samples/';
const sampleJavaFolderLocation = '../../../samples/sample-java-maven-multi-module/';

// Time we allow the Java LS to reach Standard mode. Observed on CI: 8 to 18 seconds when it works.
const JAVA_LS_TIMEOUT_MILLIS = 90000;
// The hook must outlive the Java LS wait, so that a timeout is reported with our own diagnostic message
const SETUP_HOOK_TIMEOUT_MILLIS = JAVA_LS_TIMEOUT_MILLIS + 10000;

interface JavaExtensionApi {
  serverMode: string;
  serverReady: () => Promise<boolean>;
}

/**
 * Wait until the Java LS is up in Standard mode.
 *
 * `onDidServerModeChange` is a fire-once event: it is not replayed to late listeners, so a test that only listens to it
 * hangs if the Standard mode is reached before the listener is registered. `serverMode` holds the current mode and
 * `serverReady()` stays resolved once the Standard server is ready, so neither can be missed.
 */
async function waitForJavaLsStandardMode(api: JavaExtensionApi, timeoutMillis: number) {
  if (api.serverMode === 'Standard') {
    return;
  }
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error(`Java LS did not reach Standard mode within ${timeoutMillis} ms (current mode: ${api.serverMode})`)),
      timeoutMillis
    );
  });
  try {
    await Promise.race([api.serverReady(), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

suite('Java Test Suite', () => {

  suiteSetup('Ensure readiness of extension and Java LS', async function () {
    this.timeout(SETUP_HOOK_TIMEOUT_MILLIS);
    assert.ok(vscode.extensions.getExtension('sonarsource.sonarlint-vscode'), 'Extension did not load');
    const javaExtension = vscode.extensions.getExtension('redhat.java');
    assert.ok(javaExtension, 'Java extension did not load');

    // Wait for Java extension to be activated
    await javaExtension.activate();

    const javaExtensionApi = javaExtension.exports;
    assert.ok(javaExtensionApi.serverReady, 'Java extension does not export required API');

    try {
      await Promise.all([ waitForJavaLsStandardMode(javaExtensionApi, JAVA_LS_TIMEOUT_MILLIS), activateAndShowOutput() ]);
    } catch (e) {
      // The Java LS output is otherwise lost, dump it to understand why it did not get ready
      console.log(collectJavaLanguageServerLogs(USER_DATA_DIR));
      throw e;
    }
  });

  test('should report issue on java file', async function () {
    await vscode.commands.executeCommand('SonarLint.ShowSonarLintOutput');

    const fileUri = vscode.Uri.file(
      path.join(
        __dirname,
        sampleFolderLocation,
        'sample-java-maven-multi-module',
        'module-java/src/main/java/edu/marcelo/App.java'
      )
    );
    const document = await vscode.workspace.openTextDocument(fileUri);
    await vscode.window.showTextDocument(document);

    // Check that we have 2 diagnostics in the right order
    const diags = await waitForSonarLintDiagnostics(fileUri, { atLeastIssues: 2 });
    assert.deepStrictEqual(diags.map(d => [ d.code, d.message ]), [
      [ 'java:S1130', 'Remove the declaration of thrown exception \'edu.marcelo.App$MyException\', as it cannot be thrown from method\'s body.' ],
      [ 'java:S106', 'Replace this use of System.out by a logger.' ]
    ]);

    // Check that the exception-related diagnostic has 3 code actions
    const rangeInMiddleOfThrowsMyException = new vscode.Range(8, 54, 8, 54);
    const codeActionsResult = (await vscode.commands.executeCommand<(vscode.Command | vscode.CodeAction)[]>('vscode.executeCodeActionProvider', document.uri, rangeInMiddleOfThrowsMyException, vscode.CodeActionKind.QuickFix.value));
    // With old versions of VSCode, code actions are not necessarily filtered on kind
    const expectedActionTitles = [
      "SonarQube: Deactivate rule 'java:S1130'",
      "SonarQube: Remove \"MyException\"",
      "SonarQube: Show issue details for 'java:S1130'"
    ];
    const actualCodeActionTitles = codeActionsResult.filter(c => expectedActionTitles.includes(c.title)).map(c => c.title);
    // Order of code actions is not stable, forcing lexicographic order for assertion
    actualCodeActionTitles.sort((a, b) => a.localeCompare(b));
    assert.deepStrictEqual(actualCodeActionTitles, expectedActionTitles);

    // Check that first fix has an edit that can be applied
    const quickFix = codeActionsResult.find(c => c.title === 'SonarQube: Remove "MyException"') as vscode.CodeAction;
    const fixApplied = await vscode.workspace.applyEdit(quickFix.edit!);
    assert.strictEqual(fixApplied, true);

    vscode.commands.executeCommand('workbench.action.closeActiveEditor');
  }).timeout(60 * 1000);

  test('should report issue on single java test file', async function () {
    await vscode.commands.executeCommand('SonarLint.ShowSonarLintOutput');
    const fileUri = vscode.Uri.file(
      path.join(__dirname, sampleJavaFolderLocation, 'module-java/src/test/java/edu/marcelo', 'AppTest.java')
    );
    const document = await vscode.workspace.openTextDocument(fileUri);
    await vscode.window.showTextDocument(document);

    const diags = await waitForSonarLintDiagnostics(fileUri, { atLeastIssues: 1 });

    assert.ok(diags.length >= 1, 'Expected at least 1 diagnostics, got ' + diags.length);
    const messages = new Set(diags.map(d => d.message));
    assert.ok(messages.has('Add a nested comment explaining why this method is empty, throw an UnsupportedOperationException or complete the implementation.'), 'Expected message about empty method not found');

    vscode.commands.executeCommand('workbench.action.closeActiveEditor');
  }).timeout(120 * 1000);

  suiteTeardown(function () {
    this.timeout(SETUP_TEARDOWN_HOOK_TIMEOUT);
    dumpLogOutput();
  });
});
