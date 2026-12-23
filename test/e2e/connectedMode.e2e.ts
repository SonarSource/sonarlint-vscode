/* --------------------------------------------------------------------------------------------
 * SonarLint for VisualStudio Code
 * Copyright (C) SonarSource Sàrl
 * sonarlint@sonarsource.com
 * Licensed under the LGPLv3 License. See LICENSE.txt in the project root for license information.
 * ------------------------------------------------------------------------------------------ */
import { assert } from 'chai';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { BindingService } from '../../src/connected/binding';
import { handleMessageWithConnectionSettingsService } from '../../src/connected/connectionsetup';
import { ConnectionSettingsService } from '../../src/settings/connectionsettings';
import { Commands } from '../../src/util/commands';
import { extension } from '../../src/util/util';
import * as server from './sonarCloudStaging';

const MAXIMUM_LINE_LENGTH = 50;
// The second line is longer than the maximum set on the server
const SOURCE = `def greet():
    return "this line is deliberately longer than fifty characters"
`;
const CONNECTION_TIMEOUT_MS = 30_000;
const SYNC_TIMEOUT_MS = 3 * 60_000;

suite('Connected mode with SonarQube Cloud', function () {
  // Leaves room for both waits to time out, so that they report their own failure message
  this.timeout(CONNECTION_TIMEOUT_MS + SYNC_TIMEOUT_MS + 60_000);

  const token = process.env['SONARCLOUD_IT_TOKEN'];
  const runId = `${Date.now()}-${Math.floor(Math.random() * 1_000_000)}`;
  const projectKey = `sonarlint-vscode-e2e-${runId}`;
  const profileName = `SonarQube for VS Code E2E ${runId}`;

  suiteSetup(async () => {
    // Failing rather than skipping, so that a missing secret cannot go unnoticed
    assert.isOk(token, 'The SONARCLOUD_IT_TOKEN environment variable must be set');
    await server.createProject(token, projectKey);
    await server.assignLineLengthProfile(token, projectKey, profileName, MAXIMUM_LINE_LENGTH);
    await extension.activate();
  });

  suiteTeardown(async () => {
    if (token) {
      // Both are attempted: a failed setup may have created only one of them
      const results = await Promise.allSettled([
        server.deleteProject(token, projectKey),
        server.deleteProfile(token, profileName)
      ]);
      results.filter(r => r.status === 'rejected').forEach(r => console.warn('Cleanup failed', r.reason));
    }
  });

  test('should raise the issues of the bound quality profile', async () => {
    const workspaceFolder = vscode.workspace.workspaceFolders[0];

    // Create the connection the same way the setup webview does
    await vscode.commands.executeCommand(Commands.CONNECT_TO_SONARCLOUD);
    await handleMessageWithConnectionSettingsService(
      { command: 'saveConnection', organizationKey: server.ORGANIZATION_KEY, region: 'EU', token },
      ConnectionSettingsService.instance
    );
    await waitFor(
      () =>
        ConnectionSettingsService.instance
          .getSonarCloudConnections()
          .some(c => c.connectionId === server.ORGANIZATION_KEY),
      () => 'The connection was not saved',
      CONNECTION_TIMEOUT_MS
    );

    await BindingService.instance.saveManualBinding(projectKey, workspaceFolder, server.ORGANIZATION_KEY);

    const file = path.join(workspaceFolder.uri.fsPath, 'sample.py');
    fs.writeFileSync(file, SOURCE);
    const document = await vscode.workspace.openTextDocument(file);
    await vscode.window.showTextDocument(document);

    const findIssue = () => vscode.languages.getDiagnostics(document.uri).find(d => ruleKey(d) === 'python:LineLength');
    await waitFor(
      () => findIssue() !== undefined,
      () => `python:LineLength was not raised, got: ${JSON.stringify(vscode.languages.getDiagnostics(document.uri))}`,
      SYNC_TIMEOUT_MS
    );

    const issue = findIssue();
    assert.equal(issue.range.start.line, 1);
    // Shows that the rule parameter was synchronized too, the default maximum being 120
    assert.include(issue.message, String(MAXIMUM_LINE_LENGTH));
  });
});

function ruleKey(diagnostic: vscode.Diagnostic) {
  return typeof diagnostic.code === 'object' ? diagnostic.code.value : diagnostic.code;
}

async function waitFor(condition: () => boolean, failureMessage: () => string, timeoutMs: number) {
  const deadline = Date.now() + timeoutMs;
  while (!condition()) {
    if (Date.now() > deadline) {
      assert.fail(failureMessage());
    }
    await new Promise(resolve => setTimeout(resolve, 500));
  }
}
