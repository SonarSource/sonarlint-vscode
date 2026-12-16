/* --------------------------------------------------------------------------------------------
 * SonarLint for VisualStudio Code
 * Copyright (C) SonarSource Sàrl
 * sonarlint@sonarsource.com
 * Licensed under the LGPLv3 License. See LICENSE.txt in the project root for license information.
 * ------------------------------------------------------------------------------------------ */
'use strict';

import { expect } from 'chai';
import { BindingService, ProjectBinding, showHotspotsMigrationMessage } from '../../src/connected/binding';
import { Commands } from '../../src/util/commands';
import { DONT_ASK_AGAIN_ACTION } from '../../src/util/showMessage';
import {
  ConnectionSettingsService,
  SonarCloudConnection,
  SonarQubeConnection
} from '../../src/settings/connectionsettings';

import * as VSCode from 'vscode';
import * as sinon from 'sinon';
import { SonarLintExtendedLanguageClient } from '../../src/lsp/client';
import { ServerType, WorkspaceFolderItem } from '../../src/connected/connections';
import { ExtendedClient, ExtendedServer, ConnectionCheckResult } from '../../src/lsp/protocol';
import { DEFAULT_CONNECTION_ID } from '../../src/commons';
import { sleep } from '../testutil';
import { SharedConnectedModeSettingsService } from '../../src/connected/sharedConnectedModeSettingsService';
import { selectFirstQuickPickItem, SETUP_TEARDOWN_HOOK_TIMEOUT } from './commons';

const CONNECTED_MODE_SETTINGS_SONARQUBE = 'connectedMode.connections.sonarqube';
const SONARLINT_CATEGORY = 'sonarlint';
const BINDING_SETTINGS = 'connectedMode.project';

const TEST_SONARQUBE_CONNECTION = {
  connectionId: 'test',
  serverUrl: 'https://test.sonarqube.com'
};

const DEFAULT_TEST_SONARQUBE_CONNECTION = {
  serverUrl: 'https://test.sonarqube.com'
};

const TEST_BINDING = {
  connectionId: 'test',
  projectKey: 'test.project.key'
};

const DEFAULT_TEST_BINDING = {
  projectKey: 'test.project.key'
};

const TWO = 2;

const mockClient = {
  async getRemoteProjectsForConnection(_connectionId: string): Promise<Object> {
    return { projectKey1: 'projectName1', projectKey2: 'projectName2' };
  },
  async checkConnection(connectionId: string) {
    return { connectionId, success: true };
  },
  async getSuggestedBinding(_configScopeId:string, _connectionId: string):Promise<ExtendedClient.SuggestBindingParams> {
    return {suggestions:{}};
  },
  async addedManualBindings(): Promise<void> {
    return;
  },
  async acceptedBindingSuggestion(_origin): Promise<void> {
    return;
  }
} as SonarLintExtendedLanguageClient;

const mockSettingsService = {
  async loadSonarQubeConnection(connectionId: string): Promise<SonarQubeConnection> {
    return { serverUrl: 'https://next.sonarqube.com/sonarqube', connectionId };
  },
  async loadSonarCloudConnection(connectionId: string): Promise<SonarCloudConnection> {
    return { organizationKey: 'orgKey', connectionId };
  },
  getStatusForConnection: (connectionId: string): ConnectionCheckResult => {
    console.log('Checking connection', connectionId)
    if (connectionId === 'test') {
      return { connectionId, success: true };
    } else {
      return { connectionId, success: false };
    }
  }
} as ConnectionSettingsService;


async function resetBindings() {
  return VSCode.workspace
        .getConfiguration(SONARLINT_CATEGORY, VSCode.workspace.workspaceFolders[0].uri)
        .update(BINDING_SETTINGS, undefined, VSCode.ConfigurationTarget.WorkspaceFolder);
}

const mockWorkspaceState = {
  state: {
    doNotAskAboutAutoBindingForFolder: [],
    doNotAskAboutAutoBindingForWorkspace: false
  },
  keys: () => [],
  get(identifier: string) {
    return this.state[identifier];
  },
  async update(_identifier: string, newState: boolean) {
    this.state = newState;
  }
};

const sharedConnectedModeSettingsService = {} as SharedConnectedModeSettingsService;

suite('Bindings Test Suite', () => {
  setup(async function () {
    this.timeout(SETUP_TEARDOWN_HOOK_TIMEOUT);
    // start from 1 SQ connection config
    await VSCode.workspace
      .getConfiguration(SONARLINT_CATEGORY)
      .update(CONNECTED_MODE_SETTINGS_SONARQUBE, [TEST_SONARQUBE_CONNECTION], VSCode.ConfigurationTarget.Global);

    await resetBindings();
  });

  teardown(async function () {
    this.timeout(SETUP_TEARDOWN_HOOK_TIMEOUT);
    await resetBindings();
    await VSCode.commands.executeCommand('workbench.action.closeAllEditors');
  });

  suiteTeardown('Cleanup SQ connections', async function() {
    this.timeout(SETUP_TEARDOWN_HOOK_TIMEOUT);
    await VSCode.workspace
      .getConfiguration(SONARLINT_CATEGORY)
      .update(CONNECTED_MODE_SETTINGS_SONARQUBE, undefined, VSCode.ConfigurationTarget.Global);
  });

  suite('Bindings Manager', () => {
    let underTest;
    setup(function () {
      this.timeout(SETUP_TEARDOWN_HOOK_TIMEOUT);
      underTest = new BindingService(mockClient, mockWorkspaceState, mockSettingsService, sharedConnectedModeSettingsService);
    });

    test('Save binding updates configuration', async () => {
      const workspaceFolder = VSCode.workspace.workspaceFolders[0];

      const existingBinding = VSCode.workspace
        .getConfiguration(SONARLINT_CATEGORY, workspaceFolder.uri)
        .get(BINDING_SETTINGS);
      expect(existingBinding).to.be.empty;

      await underTest.saveManualBinding(TEST_BINDING.projectKey, workspaceFolder, TEST_BINDING.connectionId);

      const updatedBinding = VSCode.workspace
        .getConfiguration(SONARLINT_CATEGORY, workspaceFolder.uri)
        .get<ProjectBinding>(BINDING_SETTINGS);
      expect(updatedBinding).to.deep.equal(TEST_BINDING);

      await underTest.deleteBinding(
        new WorkspaceFolderItem('name', workspaceFolder, TEST_BINDING.connectionId, ServerType.SonarQube)
      );

      const deletedBinding = VSCode.workspace
        .getConfiguration(SONARLINT_CATEGORY, workspaceFolder.uri)
        .get(BINDING_SETTINGS);
      expect(deletedBinding).to.be.empty;
    }).timeout(5_000);

    test('Get remote projects items correctly maps keys and names', async () => {
      const items = await underTest.getRemoteProjectsItems(TEST_SONARQUBE_CONNECTION.connectionId);
      const remoteProjects = await mockClient.getRemoteProjectsForConnection(TEST_SONARQUBE_CONNECTION.connectionId);

      const remoteProjectNames = Object.values(remoteProjects);
      const remoteProjectKeys = Object.keys(remoteProjects);

      expect(items.length).to.equal(TWO);
      expect(items[0].label).to.equal(remoteProjectNames[0]);
      expect(items[0].description).to.equal(remoteProjectKeys[0]);
      expect(items[1].label).to.equal(remoteProjectNames[1]);
      expect(items[1].description).to.equal(remoteProjectKeys[1]);
    });

    test('Folder selection QuickPick should allow to choose a folder', async () => {
      const workspaceFolders = VSCode.workspace.workspaceFolders;
      expect(workspaceFolders).to.have.lengthOf(5);

      let selectedFolder = '';
      underTest.showFolderSelectionQuickPickOrReturnDefaultSelection(workspaceFolders).then(selection => {
        selectedFolder = selection;
      });

      await selectFirstQuickPickItem();

      expect(selectedFolder).to.equal(workspaceFolders[0].name);
    }).timeout(5_000);

    test('Remove bindings of the folders the language server asks for', async () => {
      const workspaceFolder = VSCode.workspace.workspaceFolders[0];

      let binding = VSCode.workspace.getConfiguration(SONARLINT_CATEGORY, workspaceFolder.uri).get(BINDING_SETTINGS);
      expect(binding).to.be.empty;

      await underTest.saveSuggestedBinding(TEST_BINDING.projectKey, workspaceFolder, ExtendedServer.BindingSuggestionOrigin.PROJECT_NAME, TEST_BINDING.connectionId);

      binding = VSCode.workspace
        .getConfiguration(SONARLINT_CATEGORY, workspaceFolder.uri)
        .get<ProjectBinding>(BINDING_SETTINGS);
      expect(binding).to.deep.equal(TEST_BINDING);

      await underTest.removeBindingsOfFolders([workspaceFolder.uri.toString()]);

      binding = VSCode.workspace
        .getConfiguration(SONARLINT_CATEGORY, workspaceFolder.uri)
        .get<ProjectBinding>(BINDING_SETTINGS);
      expect(binding).to.be.empty;
    });

    test('Ignore folders that are not in the workspace when removing bindings', async () => {
      const workspaceFolder = VSCode.workspace.workspaceFolders[0];
      await underTest.saveSuggestedBinding(TEST_BINDING.projectKey, workspaceFolder, ExtendedServer.BindingSuggestionOrigin.PROJECT_NAME, TEST_BINDING.connectionId);

      await underTest.removeBindingsOfFolders(['file:///not/a/workspace/folder']);

      const binding = VSCode.workspace
        .getConfiguration(SONARLINT_CATEGORY, workspaceFolder.uri)
        .get<ProjectBinding>(BINDING_SETTINGS);
      expect(binding).to.deep.equal(TEST_BINDING);
    });

    test('If connectionId not provided, it should default to <default>', async () => {
      await VSCode.workspace
        .getConfiguration(SONARLINT_CATEGORY)
        .update(
          CONNECTED_MODE_SETTINGS_SONARQUBE,
          [DEFAULT_TEST_SONARQUBE_CONNECTION],
          VSCode.ConfigurationTarget.Global
        );
      await resetBindings();

      const workspaceFolder = VSCode.workspace.workspaceFolders[0];

      let binding = VSCode.workspace.getConfiguration(SONARLINT_CATEGORY, workspaceFolder.uri).get(BINDING_SETTINGS);
      expect(binding).to.be.empty;

      await underTest.saveSuggestedBinding(DEFAULT_TEST_BINDING.projectKey, workspaceFolder, ExtendedServer.BindingSuggestionOrigin.PROJECT_NAME, undefined);

      binding = VSCode.workspace
        .getConfiguration(SONARLINT_CATEGORY, workspaceFolder.uri)
        .get<ProjectBinding>(BINDING_SETTINGS);
      expect(binding).to.deep.equal({
        connectionId: DEFAULT_CONNECTION_ID,
        projectKey: 'test.project.key'
      });
    });

    test('Create Or Edit Binding', async () => {
      const workspaceFolder = VSCode.workspace.workspaceFolders[0];

      let binding = VSCode.workspace.getConfiguration(SONARLINT_CATEGORY, workspaceFolder.uri).get(BINDING_SETTINGS);
      expect(binding).to.be.empty;
      await underTest.createOrEditBinding(TEST_BINDING.connectionId, 'contextValue', workspaceFolder, 'SonarQube');
      // Wait quick pick list to display
      await sleep(100);
      await VSCode.commands.executeCommand('workbench.action.quickOpenNavigateNext');
      // Wait for the selection to happen
      await sleep(100);
      await VSCode.commands.executeCommand('workbench.action.acceptSelectedQuickOpenItem');
      // Wait settings to save
      await sleep(500);

      binding = VSCode.workspace
        .getConfiguration(SONARLINT_CATEGORY, workspaceFolder.uri)
        .get<ProjectBinding>(BINDING_SETTINGS);
      expect(binding).to.deep.equal({
        connectionId: TEST_BINDING.connectionId,
        projectKey: 'projectKey2'
      });
    });

    test('should get base server url', async () => {
      expect(await underTest.getBaseServerUrl('connectionId', ServerType.SonarQube)).to.be.equal(
        'https://next.sonarqube.com/sonarqube/dashboard'
      );
      expect(await underTest.getBaseServerUrl('connectionId', ServerType.SonarCloud)).to.be.equal(
        'https://sonarcloud.io/project/overview'
      );
    });

    test('Should not allow creating binding for broken connection', async () => {
      const workspaceFolder = VSCode.workspace.workspaceFolders[0];

      let binding = VSCode.workspace.getConfiguration(SONARLINT_CATEGORY, workspaceFolder.uri).get(BINDING_SETTINGS);
      expect(binding).to.be.empty;
      await underTest.createOrEditBinding('brokenConnection', 'contextValue', workspaceFolder, 'SonarQube');
      
      binding = VSCode.workspace
        .getConfiguration(SONARLINT_CATEGORY, workspaceFolder.uri)
        .get<ProjectBinding>(BINDING_SETTINGS);
      expect(binding).to.be.empty;
    });
  });


  suite('Assist Binding', () => {
    let underTest;
    setup(function () {
      this.timeout(SETUP_TEARDOWN_HOOK_TIMEOUT);
      underTest = new BindingService(mockClient, mockWorkspaceState, mockSettingsService, sharedConnectedModeSettingsService);
    });

    test('Should not do anything when binding already exists', async () => {
      const workspaceFolder = VSCode.workspace.workspaceFolders[0];

      const existingBinding = VSCode.workspace
        .getConfiguration(SONARLINT_CATEGORY, workspaceFolder.uri)
        .get(BINDING_SETTINGS);
      expect(existingBinding).to.be.empty;

      await underTest.saveSuggestedBinding(TEST_BINDING.projectKey, workspaceFolder, ExtendedServer.BindingSuggestionOrigin.PROJECT_NAME, TEST_BINDING.connectionId);

      const updatedBinding = VSCode.workspace
        .getConfiguration(SONARLINT_CATEGORY, workspaceFolder.uri)
        .get<ProjectBinding>(BINDING_SETTINGS);
      expect(updatedBinding).to.deep.equal(TEST_BINDING);

      let result;
      underTest.assistBinding({ connectionId: TEST_BINDING.connectionId, projectKey: TEST_BINDING.projectKey })
        .then(r => result = r);

      // assist binding will ask for quick pick
      await selectFirstQuickPickItem();

      const afterAssistance = VSCode.workspace
        .getConfiguration(SONARLINT_CATEGORY, workspaceFolder.uri)
        .get<ProjectBinding>(BINDING_SETTINGS);
      expect(afterAssistance).to.deep.equal(TEST_BINDING);
      expect(result.configurationScopeId).to.equal(workspaceFolder.uri.toString())
    }).timeout(5_000);

    test('Should create requested binding', async () => {
      const workspaceFolder = VSCode.workspace.workspaceFolders[0];

      const existingBinding = VSCode.workspace
        .getConfiguration(SONARLINT_CATEGORY, workspaceFolder.uri)
        .get(BINDING_SETTINGS);
      expect(existingBinding).to.be.empty;

      let result;
      underTest.assistBinding({ connectionId: TEST_BINDING.connectionId, projectKey: TEST_BINDING.projectKey })
        .then(r => result = r);

      await selectFirstQuickPickItem();

      const afterAssistance = VSCode.workspace
        .getConfiguration(SONARLINT_CATEGORY, workspaceFolder.uri)
        .get<ProjectBinding>(BINDING_SETTINGS);
      expect(afterAssistance).to.deep.equal(TEST_BINDING);
      expect(result.configurationScopeId).to.equal(workspaceFolder.uri.toString())
    }).timeout(5_000);
  })

  suite('Loading the bindings', () => {
    const oldBinding: ExtendedServer.BindingInfo = { scopeUri: 'file:///ws', name: 'ws', relativePath: '.', projectKey: 'old', connectionId: 'test', source: 'SETTINGS' };
    const newBinding = { ...oldBinding, projectKey: 'new' };

    function bindingServiceAnsweringLater() {
      const requests: Array<{ resolve: (bindings: ExtendedServer.BindingInfo[]) => void; reject: (error: Error) => void }> = [];
      const client = {
        getBindings: () => new Promise<ExtendedServer.BindingInfo[]>((resolve, reject) => requests.push({ resolve, reject }))
      } as unknown as SonarLintExtendedLanguageClient;
      const service = new BindingService(client, mockWorkspaceState, mockSettingsService, sharedConnectedModeSettingsService);
      return { service, requests };
    }

    const nextTick = () => new Promise(resolve => setTimeout(resolve, 0));

    test('Should fetch once per refresh and announce every update', async () => {
      const { service, requests } = bindingServiceAnsweringLater();
      let announced = 0;
      service.onDidChangeBindings(() => announced++);

      service.refreshBindings();
      service.refreshBindings();
      await nextTick();
      requests[0].resolve([oldBinding]);
      await nextTick();
      requests[1].resolve([newBinding]);
      await nextTick();

      expect(requests).to.have.length(2);
      expect(announced).to.equal(2);
      expect(service.allBindings()).to.deep.equal([newBinding]);
    });

    test('Should not send a request while the previous one is running', async () => {
      const { service, requests } = bindingServiceAnsweringLater();

      service.refreshBindings();
      service.refreshBindings();
      await nextTick();
      expect(requests).to.have.length(1);
      requests[0].resolve([oldBinding]);
      await nextTick();

      expect(requests).to.have.length(2);
    });

    test('Should keep the previous bindings when a request fails and still serve the next refresh', async () => {
      const { service, requests } = bindingServiceAnsweringLater();
      service.refreshBindings();
      await nextTick();
      requests[0].resolve([oldBinding]);
      await nextTick();

      service.refreshBindings();
      await nextTick();
      requests[1].reject(new Error('failed'));
      await nextTick();
      expect(service.allBindings()).to.deep.equal([oldBinding]);

      service.refreshBindings();
      await nextTick();
      requests[2].resolve([newBinding]);
      await nextTick();
      expect(service.allBindings()).to.deep.equal([newBinding]);
    });

    test('Should keep the bindings without connection apart from the bound ones', async () => {
      const { service, requests } = bindingServiceAnsweringLater();
      const withoutConnection: ExtendedServer.BindingInfo = {
        scopeUri: 'file:///ws/moduleB',
        name: 'moduleB',
        relativePath: 'moduleB',
        projectKey: 'module-b',
        source: 'SONAR_CONFIG',
        status: 'MISSING_CONNECTION',
        serverUrl: 'http://unknown'
      };

      service.refreshBindings();
      await nextTick();
      requests[0].resolve([oldBinding, withoutConnection]);
      await nextTick();

      expect(service.allBindings()).to.deep.equal([oldBinding]);
      expect(service.unresolvedBindings()).to.deep.equal([withoutConnection]);
      expect(service.getBoundProjectKeys(undefined)).to.deep.equal([]);
      expect(service.getBoundProjectKeys('test')).to.deep.equal(['old']);
    });

    suite('Warning about the bindings without connection', () => {
      const withoutConnection: ExtendedServer.BindingInfo = {
        scopeUri: 'file:///ws/moduleB',
        name: 'moduleB',
        relativePath: 'moduleB',
        projectKey: 'module-b',
        source: 'SONAR_CONFIG',
        status: 'MISSING_CONNECTION',
        serverUrl: 'http://unknown'
      };
      let warning: sinon.SinonStub;

      setup(() => {
        warning = sinon.stub(VSCode.window, 'showWarningMessage').resolves(undefined);
      });

      teardown(() => {
        warning.restore();
      });

      test('Should warn once, however many times the bindings are refreshed', async () => {
        const { service, requests } = bindingServiceAnsweringLater();

        service.refreshBindings();
        await nextTick();
        requests[0].resolve([oldBinding, withoutConnection]);
        await nextTick();
        service.refreshBindings();
        await nextTick();
        requests[1].resolve([oldBinding, withoutConnection]);
        await nextTick();

        expect(warning.calledOnce).to.be.true;
        expect(warning.firstCall.args[0]).to.equal('1 folder is bound to a project whose connection is not configured.');
      });

      test('Should not warn when every binding has its connection', async () => {
        const { service, requests } = bindingServiceAnsweringLater();

        service.refreshBindings();
        await nextTick();
        requests[0].resolve([oldBinding]);
        await nextTick();

        expect(warning.called).to.be.false;
      });

      test('Should warn later if the first answer had none to report', async () => {
        const { service, requests } = bindingServiceAnsweringLater();

        service.refreshBindings();
        await nextTick();
        requests[0].resolve([]);
        await nextTick();
        service.refreshBindings();
        await nextTick();
        requests[1].resolve([withoutConnection]);
        await nextTick();

        expect(warning.calledOnce).to.be.true;
      });
    });
  });

  suite('Hotspots migration message', () => {
    const params = {
      doNotShowAgainId: 'hotspotsMigration.test',
      text: 'Hotspots are deprecated, ask an administrator to run the migration.',
      docsUrl: 'https://docs.example.com/hotspots-migration'
    };

    function inMemoryState(initial: Record<string, unknown> = {}) {
      const values = { ...initial };
      return {
        values,
        keys: () => Object.keys(values),
        get: (key: string, defaultValue?: unknown) => (key in values ? values[key] : defaultValue),
        update: async (key: string, value: unknown) => {
          values[key] = value;
        }
      } as unknown as VSCode.Memento & { values: Record<string, unknown> };
    }

    teardown(() => {
      sinon.restore();
    });

    test('Should show the text with Learn more and dismiss actions', async () => {
      const showWarning = sinon.stub(VSCode.window, 'showWarningMessage').resolves(undefined);

      await showHotspotsMigrationMessage(params, inMemoryState());

      expect(showWarning.calledOnceWithExactly(params.text, 'Learn more', DONT_ASK_AGAIN_ACTION)).to.be.true;
    });

    test('Should open the docs when Learn more is chosen', async () => {
      sinon.stub(VSCode.window, 'showWarningMessage').resolves('Learn more' as unknown as VSCode.MessageItem);
      const executeCommand = sinon.stub(VSCode.commands, 'executeCommand').resolves(undefined);
      const state = inMemoryState();

      await showHotspotsMigrationMessage(params, state);

      expect(executeCommand.calledOnce).to.be.true;
      expect(executeCommand.firstCall.args[0]).to.equal(Commands.OPEN_BROWSER);
      expect((executeCommand.firstCall.args[1] as VSCode.Uri).toString()).to.equal(params.docsUrl);
      expect(state.values[params.doNotShowAgainId]).to.be.undefined;
    });

    test('Should remember the dismissal under the given id', async () => {
      sinon.stub(VSCode.window, 'showWarningMessage').resolves(DONT_ASK_AGAIN_ACTION as unknown as VSCode.MessageItem);
      const state = inMemoryState();

      await showHotspotsMigrationMessage(params, state);

      expect(state.values[params.doNotShowAgainId]).to.be.true;
    });

    test('Should not show the message once dismissed', async () => {
      const showWarning = sinon.stub(VSCode.window, 'showWarningMessage').resolves(undefined);

      await showHotspotsMigrationMessage(params, inMemoryState({ [params.doNotShowAgainId]: true }));

      expect(showWarning.called).to.be.false;
    });
  });
});
