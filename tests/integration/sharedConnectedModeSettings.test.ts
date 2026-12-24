/* --------------------------------------------------------------------------------------------
 * SonarLint for VisualStudio Code
 * Copyright (C) SonarSource Sàrl
 * sonarlint@sonarsource.com
 * Licensed under the LGPLv3 License. See LICENSE.txt in the project root for license information.
 * ------------------------------------------------------------------------------------------ */
'use strict';

import { SonarLintExtendedLanguageClient } from '../../src/lsp/client';
import { ExtensionContext } from 'vscode';
import { SharedConnectedModeSettingsService } from '../../src/connected/sharedConnectedModeSettingsService';
import * as vscode from 'vscode';
import { expect } from 'chai';
import { TextEncoder } from 'node:util';
import * as path from 'node:path';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import * as sinon from 'sinon';
import { SETUP_TEARDOWN_HOOK_TIMEOUT } from '../commons';
import { deduplicateSuggestions } from '../../src/util/connectionSuggestionUtils';
import { BindingSuggestionOrigin } from '../../src/lsp/protocol';

const SHARED_CONNECTED_MODE_FILE_CONTENT = '{\n'
 + '    "sonarCloudOrganization": "sonarsource",\n'
 + '    "projectKey": "autoscan.net"\n'
 + '    "region": "EU",\n'
 + '}';

const mockClient = ({
  async getSharedConnectedModeConfigFileContent(configScopeId) {
    return {
      jsonFileContent: SHARED_CONNECTED_MODE_FILE_CONTENT        
    };
  }
} as unknown) as SonarLintExtendedLanguageClient;

const fakeContext = {
  globalState: null,
  workspaceState: {
    get<T>(key: string): T | undefined {
      return null;
    }
  },
  subscriptions: null,
  extension: null
} as ExtensionContext;

let tempFiles = [];
suite('Shared Connected Mode service test suite', () => {
  let underTest: SharedConnectedModeSettingsService;
  setup(function () {
    this.timeout(SETUP_TEARDOWN_HOOK_TIMEOUT);
    SharedConnectedModeSettingsService.init(mockClient, fakeContext);
    underTest = SharedConnectedModeSettingsService.instance;
  });

  teardown(async function () {
    this.timeout(SETUP_TEARDOWN_HOOK_TIMEOUT);
    for (const fileUri of tempFiles) {
      await vscode.workspace.fs.delete(fileUri);
    }
    tempFiles = [];
  });

  test('Should name file connectedMode.json when no solutions in the folder', async () => {
    const workspaceFolderUri = vscode.workspace.workspaceFolders[0].uri;

    const result = await underTest.computeSharedConnectedModeFileName(workspaceFolderUri.toString());

    expect(result).to.equal('connectedMode.json');
  });

  test('Should name file by solution when one solution in the folder', async () => {
    const workspaceFolder1 = vscode.workspace.workspaceFolders[0];
    const solutionFileName = 'mySolution.sln';
    const solutionFileUri = vscode.Uri.file(path.join(workspaceFolder1.uri.fsPath, solutionFileName));

    await vscode.workspace.fs.writeFile(solutionFileUri, new TextEncoder().encode(''));
    tempFiles.push(solutionFileUri);

    const result = await underTest.computeSharedConnectedModeFileName(workspaceFolder1.uri.toString());

    expect(result).to.equal('mySolution.json');
  });

  test('Should name file by solution when one solution in the folder (.slnx format)', async () => {
    const workspaceFolder1 = vscode.workspace.workspaceFolders[0];
    const solutionFileName = 'mySolution.slnx';
    const solutionFileUri = vscode.Uri.file(path.join(workspaceFolder1.uri.fsPath, solutionFileName));

    await vscode.workspace.fs.writeFile(solutionFileUri, new TextEncoder().encode(''));
    tempFiles.push(solutionFileUri);

    const result = await underTest.computeSharedConnectedModeFileName(workspaceFolder1.uri.toString());

    expect(result).to.equal('mySolution.json');
  });

  test('Should propose distinct options when multiple solutions in the folder', async () => {
    const workspaceFolder1 = vscode.workspace.workspaceFolders[0];
    const solutionFileUri1 = vscode.Uri.file(path.join(workspaceFolder1.uri.fsPath, 'mySolution1.sln'));
    const solutionFileUri2 = vscode.Uri.file(path.join(workspaceFolder1.uri.fsPath, 'myOtherSolution.sln'));

    await vscode.workspace.fs.writeFile(solutionFileUri1, new TextEncoder().encode(''));
    await vscode.workspace.fs.writeFile(solutionFileUri2, new TextEncoder().encode(''));
    tempFiles.push(solutionFileUri1, solutionFileUri2);

    const showQuickPick = sinon.stub(vscode.window, 'showQuickPick');
    try {
      showQuickPick.onFirstCall().resolves('myOtherSolution');
      showQuickPick.onSecondCall().resolves(undefined);

      expect(await underTest.computeSharedConnectedModeFileName(workspaceFolder1.uri.toString()))
        .to.equal('myOtherSolution.json');
      expect(showQuickPick.firstCall.args[0]).to.have.members(['mySolution1', 'myOtherSolution']);

      expect(await underTest.computeSharedConnectedModeFileName(workspaceFolder1.uri.toString())).to.be.null;
    } finally {
      showQuickPick.restore();
    }
  });

  test('Should use current solutions when an export is repeated or solutions change', async () => {
    const folder = vscode.Uri.file(await mkdtemp(path.join(tmpdir(), 'sonarlint-shared-binding-')));
    const folderUri = folder.toString();
    const fileSystem = vscode.workspace.fs;
    const originalSolution = vscode.Uri.joinPath(folder, 'original.sln');
    const renamedSolution = vscode.Uri.joinPath(folder, 'renamed.slnx');
    const duplicateName = vscode.Uri.joinPath(folder, 'renamed.sln');
    const showQuickPick = sinon.stub(vscode.window, 'showQuickPick').resolves(undefined);

    try {
      expect(await underTest.computeSharedConnectedModeFileName(folderUri)).to.equal('connectedMode.json');

      await fileSystem.writeFile(originalSolution, new Uint8Array());
      expect(await underTest.computeSharedConnectedModeFileName(folderUri)).to.equal('original.json');
      expect(await underTest.computeSharedConnectedModeFileName(folderUri)).to.equal('original.json');

      await fileSystem.rename(originalSolution, renamedSolution);
      expect(await underTest.computeSharedConnectedModeFileName(folderUri)).to.equal('renamed.json');

      await fileSystem.writeFile(duplicateName, new Uint8Array());
      expect(await underTest.computeSharedConnectedModeFileName(folderUri)).to.equal('renamed.json');

      await fileSystem.delete(renamedSolution);
      await fileSystem.delete(duplicateName);
      expect(await underTest.computeSharedConnectedModeFileName(folderUri)).to.equal('connectedMode.json');
      expect(showQuickPick.called).to.be.false;
    } finally {
      showQuickPick.restore();
      await fileSystem.delete(folder, { recursive: true });
    }
  });

  test('Should create shared connected mode config file', async () => {
    const workspaceFolder = vscode.workspace.workspaceFolders[0];
    const workspaceFolderUri = workspaceFolder.uri;
    const expectedFileUri = vscode.Uri.file(path.resolve(workspaceFolderUri.fsPath, '.sonarlint/connectedMode.json'));

    await rm(expectedFileUri.fsPath, { force: true });

    await underTest.createSharedConnectedModeSettingsFile(workspaceFolder);

    const fileContent = await vscode.workspace.fs.readFile(expectedFileUri);

    expect(fileContent).to.not.be.null;
    expect(fileContent.toString()).to.contain(SHARED_CONNECTED_MODE_FILE_CONTENT);

    await rm(expectedFileUri.fsPath, { force: true });
  }).timeout(5000);

  test('Should deduplicate suggestions', () => {
    const suggestions1 = [
      {
        connectionSuggestion: {
          serverUrl: 'localhost:9000',
          projectKey: 'myProject'
        },
        origin: BindingSuggestionOrigin.SHARED_CONFIGURATION
      },
      {
        connectionSuggestion: {
          serverUrl: 'localhost:9000',
          projectKey: 'myProject'
        },
        origin: BindingSuggestionOrigin.SHARED_CONFIGURATION
      },
      {
        connectionSuggestion: {
          organization: 'myOrg',
          projectKey: 'myProject'
        },
        origin: BindingSuggestionOrigin.SHARED_CONFIGURATION
      },
      {
        connectionSuggestion: {
          serverUrl: 'localhost:9090',
          projectKey: 'myProject'
        },
        origin: BindingSuggestionOrigin.SHARED_CONFIGURATION
      }
    ];

    const uniqueSuggestions1 = deduplicateSuggestions(suggestions1);

    expect(uniqueSuggestions1.length).to.equal(3);


    const suggestions2 = [
      {
        connectionSuggestion: {
          serverUrl: 'localhost:9000',
          projectKey: 'myProject'
        },
        origin: BindingSuggestionOrigin.PROJECT_NAME
      },
      {
        connectionSuggestion: {
          serverUrl: 'localhost:9000',
          projectKey: 'myProject212'
        },
        origin: BindingSuggestionOrigin.PROJECT_NAME
      },
      {
        connectionSuggestion: {
          organization: 'myOrg',
          projectKey: 'myProject'
        },
        origin: BindingSuggestionOrigin.PROJECT_NAME
      },
      {
        connectionSuggestion: {
          serverUrl: 'localhost:9090',
          projectKey: 'myProject'
        },
        origin: BindingSuggestionOrigin.PROJECT_NAME
      }
    ];

    const uniqueSuggestions2 = deduplicateSuggestions(suggestions2);

    expect(uniqueSuggestions2.length).to.equal(4);

    const suggestions3 = [
      {
        connectionSuggestion: {
          organization: 'myOrg',
          projectKey: 'myProject'
        },
        origin: BindingSuggestionOrigin.SHARED_CONFIGURATION
      },
      {
        connectionSuggestion: {
          organization: 'myOrg',
          projectKey: 'myProject'
        },
        origin: BindingSuggestionOrigin.SHARED_CONFIGURATION
      },
      {
        connectionSuggestion: {
          organization: 'myOrg',
          projectKey: 'myProject'
        },
        origin: BindingSuggestionOrigin.SHARED_CONFIGURATION
      },
      {
        connectionSuggestion: {
          organization: 'myOrg',
          projectKey: 'myProject'
        },
        origin: BindingSuggestionOrigin.SHARED_CONFIGURATION
      }
    ];

    const uniqueSuggestions3 = deduplicateSuggestions(suggestions3);

    expect(uniqueSuggestions3.length).to.equal(1);
  });
});
