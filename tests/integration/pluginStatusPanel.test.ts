/* --------------------------------------------------------------------------------------------
 * SonarLint for VisualStudio Code
 * Copyright (C) SonarSource Sàrl
 * sonarlint@sonarsource.com
 * Licensed under the LGPLv3 License. See LICENSE.txt in the project root for license information.
 * ------------------------------------------------------------------------------------------ */
'use strict';

import { expect } from 'chai';
import * as sinon from 'sinon';
import * as vscode from 'vscode';
import { IdeLabsFlagManagementService } from '../../src/labs/ideLabsFlagManagementService';
import {
  PluginStatusPanel,
  apiScopeForFolder,
  formatSource,
  renderStatus
} from '../../src/plugin/pluginStatusPanel';
import { SETUP_TEARDOWN_HOOK_TIMEOUT } from '../commons';

suite('pluginStatusPanel', () => {

  suite('renderStatus', () => {
    test('renders Active with green dot', () => {
      const html = renderStatus('ACTIVE');
      expect(html).to.contain('status-active');
      expect(html).to.contain('Active');
      expect(html).to.contain('status-dot');
    });

    test('renders Failed with red dot', () => {
      const html = renderStatus('FAILED');
      expect(html).to.contain('status-failed');
      expect(html).to.contain('Failed');
      expect(html).to.contain('status-dot');
    });

    test('renders Downloading with orange dot', () => {
      const html = renderStatus('DOWNLOADING');
      expect(html).to.contain('status-downloading');
      expect(html).to.contain('Downloading...');
    });

    test('renders Disabled with a dot', () => {
      const html = renderStatus('DISABLED');
      expect(html).to.contain('status-disabled');
      expect(html).to.contain('Disabled');
      expect(html).to.contain('status-dot');
    });

    test('renders Synced with green dot', () => {
      const html = renderStatus('SYNCED');
      expect(html).to.contain('status-synced');
      expect(html).to.contain('Synced');
    });

    test('renders states without a dedicated style as plain text', () => {
      const html = renderStatus('PREMIUM');
      expect(html).to.contain('PREMIUM');
      expect(html).not.to.contain('status-active');
      expect(html).not.to.contain('status-dot');
    });
  });

  suite('apiScopeForFolder', () => {
    test('is null without a folder', () => {
      expect(apiScopeForFolder(undefined)).to.be.null;
    });

    test('is null for a standalone folder', () => {
      expect(apiScopeForFolder({ label: 'app', configScopeId: 'file:///app', isStandalone: true })).to.be.null;
    });

    test('is the scope id for a bound folder', () => {
      expect(apiScopeForFolder({ label: 'app', configScopeId: 'file:///app', isStandalone: false })).to.equal(
        'file:///app'
      );
    });

    test('is null for a bound folder without scope id', () => {
      expect(apiScopeForFolder({ label: 'app', configScopeId: '', isStandalone: false })).to.be.null;
    });
  });

  suite('formatSource', () => {
    test('formats EMBEDDED source as SonarQube for VS Code with extension version', () => {
      expect(formatSource('EMBEDDED')).to.match(/^SonarQube for VS Code \d+\.\d+/);
    });

    test('formats ON_DEMAND source as SonarQube for VS Code with extension version', () => {
      expect(formatSource('ON_DEMAND')).to.match(/^SonarQube for VS Code \d+\.\d+/);
    });

    test('formats SONARQUBE_SERVER source without version when serverVersion is absent', () => {
      expect(formatSource('SONARQUBE_SERVER')).to.equal('SonarQube Server');
    });

    test('formats SONARQUBE_SERVER source with version when serverVersion is provided', () => {
      expect(formatSource('SONARQUBE_SERVER', '2025.1')).to.equal('SonarQube Server 2025.1');
    });

    test('formats SONARQUBE_CLOUD source', () => {
      expect(formatSource('SONARQUBE_CLOUD')).to.equal('SonarQube Cloud');
    });

    test('formats unknown source as raw value', () => {
      expect(formatSource('UNKNOWN_SOURCE')).to.equal('UNKNOWN_SOURCE');
    });
  });

  suite('telemetry', () => {
    let mockLanguageClient: any;
    let isIdeLabsEnabledStub: sinon.SinonStub;

    setup(function () {
      this.timeout(SETUP_TEARDOWN_HOOK_TIMEOUT);
      mockLanguageClient = {
        supportedLanguagesPanelOpened: sinon.stub(),
        supportedLanguagesPanelCtaClicked: sinon.stub(),
        getPluginStatuses: sinon.stub().resolves({ pluginStatuses: [] })
      };
      isIdeLabsEnabledStub = sinon.stub(IdeLabsFlagManagementService.instance, 'isIdeLabsEnabled');
    });

    teardown(() => {
      sinon.restore();
      (PluginStatusPanel as any).instance = undefined;
    });

    test('supportedLanguagesPanelOpened is sent when the panel is shown', async () => {
      isIdeLabsEnabledStub.returns(true);

      const fakeInstance = Object.create(PluginStatusPanel.prototype);
      fakeInstance.fetchAndShow = sinon.stub().resolves();
      (PluginStatusPanel as any).instance = fakeInstance;

      const fakeContext = {} as vscode.ExtensionContext;
      await PluginStatusPanel.showSupportedLanguages(fakeContext, mockLanguageClient);

      expect(
        mockLanguageClient.supportedLanguagesPanelOpened.calledOnce,
        'supportedLanguagesPanelOpened should be called once when the panel is shown'
      ).to.be.true;
    });

    test('supportedLanguagesPanelOpened is not sent when IDE Labs is disabled', async () => {
      isIdeLabsEnabledStub.returns(false);

      const fakeContext = {} as vscode.ExtensionContext;
      await PluginStatusPanel.showSupportedLanguages(fakeContext, mockLanguageClient);

      expect(
        mockLanguageClient.supportedLanguagesPanelOpened.notCalled,
        'supportedLanguagesPanelOpened should not be called when IDE Labs is disabled'
      ).to.be.true;
    });

    test('supportedLanguagesPanelCtaClicked is sent when the setup connection button is clicked', () => {
      const executeCommandStub = sinon.stub(vscode.commands, 'executeCommand');

      const panelInstance = Object.create(PluginStatusPanel.prototype);
      panelInstance.languageClient = mockLanguageClient;

      (panelInstance as any).handleMessage({ command: 'setupConnection' });

      expect(
        mockLanguageClient.supportedLanguagesPanelCtaClicked.calledOnce,
        'supportedLanguagesPanelCtaClicked should be called once when setup connection is clicked'
      ).to.be.true;
      expect(executeCommandStub.called, 'A VS Code command should be executed after the telemetry call').to.be.true;
    });
  });

  suite('refresh', () => {
    const standaloneFolder = { label: 'app', configScopeId: 'file:///app', isStandalone: true };
    const boundFolder = { label: 'app (server)', configScopeId: 'file:///bound', isStandalone: false };
    const pushedStatus = {
      pluginName: 'PushedAnalyzer',
      state: 'ACTIVE' as const,
      source: 'EMBEDDED' as const,
      language: 'JAVA'
    };

    let postMessage: sinon.SinonStub;

    function installPanel(selectedScopeId: string, folders = [standaloneFolder, boundFolder]) {
      postMessage = sinon.stub();
      const instance = Object.create(PluginStatusPanel.prototype);
      instance.panel = { webview: { postMessage } };
      instance.selectedScopeId = selectedScopeId;
      instance.getFolders = () => folders;
      (PluginStatusPanel as any).instance = instance;
    }

    teardown(() => {
      (PluginStatusPanel as any).instance = undefined;
    });

    test('applies a null-scope push when the selected folder is standalone', async () => {
      installPanel(standaloneFolder.configScopeId);

      await PluginStatusPanel.refresh([pushedStatus], null);

      expect(postMessage.calledOnce).to.be.true;
      expect(postMessage.firstCall.args[0].html).to.contain('PushedAnalyzer');
    });

    test('drops a null-scope push when the selected folder is bound', async () => {
      installPanel(boundFolder.configScopeId);

      await PluginStatusPanel.refresh([pushedStatus], null);

      expect(postMessage.calledOnce).to.be.true;
      expect(postMessage.firstCall.args[0].html).to.be.undefined;
    });

    test('applies a push whose scope matches the selected bound folder', async () => {
      installPanel(boundFolder.configScopeId);

      await PluginStatusPanel.refresh([pushedStatus], boundFolder.configScopeId);

      expect(postMessage.firstCall.args[0].html).to.contain('PushedAnalyzer');
    });

    suite('without workspace folder', () => {
      test('applies a null-scope push', async () => {
        installPanel('', []);

        await PluginStatusPanel.refresh([pushedStatus], null);

        expect(postMessage.calledOnce).to.be.true;
        expect(postMessage.firstCall.args[0].html).to.contain('PushedAnalyzer');
      });

      test('applies a push with an empty scope id', async () => {
        installPanel('', []);

        await PluginStatusPanel.refresh([pushedStatus], '');

        expect(postMessage.firstCall.args[0].html).to.contain('PushedAnalyzer');
      });

      test('drops a push for a bound scope', async () => {
        installPanel('', []);

        await PluginStatusPanel.refresh([pushedStatus], boundFolder.configScopeId);

        expect(postMessage.calledOnce).to.be.true;
        expect(postMessage.firstCall.args[0].html).to.be.undefined;
      });
    });
  });

});
