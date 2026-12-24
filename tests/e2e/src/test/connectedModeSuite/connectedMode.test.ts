/* --------------------------------------------------------------------------------------------
 * SonarLint for VisualStudio Code
 * Copyright (C) SonarSource Sàrl
 * sonarlint@sonarsource.com
 * Licensed under the LGPLv3 License. See LICENSE.txt in the project root for license information.
 * ------------------------------------------------------------------------------------------ */
import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { activateAndShowOutput, dumpLogOutput } from '../common/util';
import * as server from './sonarCloudStaging';

const MAXIMUM_LINE_LENGTH = 50;
// The second line is longer than the maximum set on the server
const SOURCE = `def greet():
    return "this line is deliberately longer than fifty characters"
`;
// Not the one declared with the token in the user settings: see declareConnection
const CONNECTION_ID = 'sonarlint-it';
const MIGRATION_TIMEOUT_MS = 60_000;
const SYNC_TIMEOUT_MS = 3 * 60_000;

suite('Connected mode with SonarQube Cloud', function () {
  // Leaves room for both waits to time out, so that they report their own failure message
  this.timeout(MIGRATION_TIMEOUT_MS + SYNC_TIMEOUT_MS + 60_000);

  const token = process.env['SONARCLOUD_IT_TOKEN'];
  const runId = `${Date.now()}-${Math.floor(Math.random() * 1_000_000)}`;
  const projectKey = `sonarlint-vscode-e2e-${runId}`;
  const profileName = `SonarQube for VS Code E2E ${runId}`;

  suiteSetup(async () => {
    // Failing rather than skipping, so that a missing secret cannot go unnoticed
    assert.ok(token, 'The SONARCLOUD_IT_TOKEN environment variable must be set');
    await server.createProject(token, projectKey);
    await server.assignLineLengthProfile(token, projectKey, profileName, MAXIMUM_LINE_LENGTH);
  });

  teardown(function () {
    if (this.currentTest?.state === 'failed') {
      dumpLogOutput();
    }
  });

  suiteTeardown(async () => {
    if (token) {
      // Project first, as it uses the profile. Both are attempted: a failed setup may have created only one of them
      await server.deleteProject(token, projectKey).catch(e => console.warn('Cleanup failed', e));
      await server.deleteProfile(token, profileName).catch(e => console.warn('Cleanup failed', e));
    }
  });

  test('should raise the issues of the bound quality profile', async () => {
    const workspaceFolder = vscode.workspace.workspaceFolders![0];

    await activateAndShowOutput();
    await migrateConnectionToken();
    await declareConnection();

    await vscode.workspace
      .getConfiguration('sonarlint', workspaceFolder.uri)
      .update(
        'connectedMode.project',
        { connectionId: CONNECTION_ID, projectKey },
        vscode.ConfigurationTarget.WorkspaceFolder
      );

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

    const issue = findIssue()!;
    assert.strictEqual(issue.range.start.line, 1);
    // Shows that the rule parameter was synchronized too, the default maximum being 120
    assert.ok(issue.message.includes(String(MAXIMUM_LINE_LENGTH)), issue.message);
  });
});

/**
 * The connection is declared in the user settings, with its token. On activation, the extension offers to move that
 * token to the secure storage, which is the only place the language server reads it from: accept that notification.
 */
async function migrateConnectionToken() {
  const hasTokenInSettings = () =>
    vscode.workspace
      .getConfiguration('sonarlint')
      .get<{ token?: string }[]>('connectedMode.connections.sonarcloud', [])
      .some(connection => connection.token);

  // Otherwise, its absence afterwards would not show that it was migrated
  assert.ok(hasTokenInSettings(), 'The user settings do not declare a connection with a token');

  await waitFor(
    async () => {
      await vscode.commands.executeCommand('notifications.focusFirstToast');
      await vscode.commands.executeCommand('notification.acceptPrimaryAction');
      return !hasTokenInSettings();
    },
    () => 'The token of the connection was not moved to the secure storage',
    MIGRATION_TIMEOUT_MS
  );
}

/**
 * Replaces the connection used for the migration with a new one, sharing its token as it is stored per organization.
 * The language server may have tried the former one before its token was migrated, and would not synchronize it.
 */
async function declareConnection() {
  await vscode.workspace
    .getConfiguration('sonarlint')
    .update(
      'connectedMode.connections.sonarcloud',
      [{ connectionId: CONNECTION_ID, organizationKey: server.ORGANIZATION_KEY, region: 'EU' }],
      vscode.ConfigurationTarget.Global
    );
}

function ruleKey(diagnostic: vscode.Diagnostic) {
  return typeof diagnostic.code === 'object' ? diagnostic.code.value : diagnostic.code;
}

async function waitFor(
  condition: () => boolean | Promise<boolean>,
  failureMessage: () => string,
  timeoutMs: number
) {
  const deadline = Date.now() + timeoutMs;
  while (!(await condition())) {
    if (Date.now() > deadline) {
      assert.fail(failureMessage());
    }
    await new Promise(resolve => setTimeout(resolve, 500));
  }
}
