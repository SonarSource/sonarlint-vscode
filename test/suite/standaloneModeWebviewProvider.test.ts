/* --------------------------------------------------------------------------------------------
 * SonarLint for VisualStudio Code
 * Copyright (C) SonarSource Sàrl
 * sonarlint@sonarsource.com
 * Licensed under the LGPLv3 License. See LICENSE.txt in the project root for license information.
 * ------------------------------------------------------------------------------------------ */
'use strict';

import { expect } from 'chai';
import * as sinon from 'sinon';
import { ExtendedServer } from '../../src/lsp/protocol';
import * as standaloneLanguages from '../../src/settings/standaloneLanguages';
import { StandaloneModeWebviewProvider } from '../../src/standalone/standaloneModeWebviewProvider';

suite('Standalone mode view', () => {
  let postMessage: sinon.SinonStub;
  let listStandaloneLanguages: sinon.SinonStub;
  let getPluginStatuses: sinon.SinonStub;
  let setStandaloneEnabledLanguages: sinon.SinonStub;
  let retryLanguageDownload: sinon.SinonStub;
  let provider: StandaloneModeWebviewProvider;
  let saved: string[] | null;

  setup(() => {
    saved = null;
    sinon.stub(standaloneLanguages, 'getStandaloneEnabledLanguages').callsFake(() => saved);
    sinon.stub(standaloneLanguages, 'saveStandaloneEnabledLanguages').callsFake(async languages => {
      saved = [...languages];
    });
    postMessage = sinon.stub().resolves();
    listStandaloneLanguages = sinon.stub().resolves({
      languages: ['CPP', 'PYTHON', 'SECRETS'].map(key => ({ language: key, key, name: key }))
    });
    getPluginStatuses = sinon.stub().resolves({
      pluginStatuses: [
        dto('PYTHON', 'Python', 'DISABLED', 'EMBEDDED'),
        dto('SECRETS', 'Secrets', 'ACTIVE', 'EMBEDDED'),
        dto('CPP', 'C++', 'FAILED', 'ON_DEMAND'),
        dto('SHELL', 'Shell', 'PREMIUM', 'EMBEDDED')
      ]
    });
    setStandaloneEnabledLanguages = sinon.stub().resolves();
    retryLanguageDownload = sinon.stub().resolves();
    provider = new StandaloneModeWebviewProvider({} as never, {
      listStandaloneLanguages,
      getPluginStatuses,
      setStandaloneEnabledLanguages,
      retryLanguageDownload
    } as never);
    (provider as unknown as { view: unknown }).view = { webview: { postMessage } };
  });

  teardown(() => sinon.restore());

  function postedRows(): Array<{ name: string; actionLabel: string | null; statusLabel: string; statusKind: string; canRetry: boolean }> {
    return postMessage.lastCall.args[0].rows;
  }

  test('loads standalone statuses and posts Enable, Disable and Retry rows', async () => {
    await message(provider, { command: 'ready' });

    expect(getPluginStatuses.calledOnceWithExactly(null)).to.be.true;
    const rows = postedRows();
    expect(rows.map(row => row.name)).to.deep.equal(['C++', 'Secrets', 'Python', 'Shell']);
    expect(rows.find(row => row.name === 'Python')).to.include({ actionLabel: 'Enable', statusLabel: 'Disabled', canRetry: false });
    expect(rows.find(row => row.name === 'Secrets')).to.include({ actionLabel: 'Disable', statusLabel: 'Active', statusKind: 'active' });
    expect(rows.find(row => row.name === 'C++')).to.include({ actionLabel: 'Disable', statusLabel: 'Failed', canRetry: true, statusKind: 'failed' });
    expect(rows.find(row => row.name === 'Shell')).to.include({
      actionLabel: null,
      statusLabel: 'Only with Cloud or Server',
      statusKind: 'muted',
      canRetry: false
    });
  });

  test('matches the statuses with the catalog by the name of the enum value sent by the language server', async () => {
    listStandaloneLanguages.resolves({
      languages: [
        { language: 'PYTHON', name: 'Python' },
        { language: 'CPP', name: 'C++' }
      ]
    });
    getPluginStatuses.resolves({
      pluginStatuses: [
        { language: 'PYTHON', pluginName: 'Python', state: 'ACTIVE', source: 'EMBEDDED' },
        { language: 'CPP', pluginName: 'C++', state: 'FAILED', source: 'ON_DEMAND' },
        { language: 'JAVASCRIPT', pluginName: 'JavaScript', state: 'ACTIVE', source: 'EMBEDDED' }
      ]
    });

    await message(provider, { command: 'ready' });

    const rows = postMessage.lastCall.args[0].rows;
    expect(rows.find(row => row.name === 'Python')).to.include({ language: 'PYTHON', connectedOnly: false, statusLabel: 'Active' });
    expect(rows.find(row => row.name === 'C++')).to.include({ language: 'CPP', connectedOnly: false, statusLabel: 'Failed', canRetry: true });
    expect(rows.find(row => row.name === 'JavaScript')).to.include({ connectedOnly: true });
  });

  test('replaces its selection with the one that was saved elsewhere', async () => {
    saved = ['CPP'];
    await message(provider, { command: 'ready' });

    provider.rememberEnabled(['CPP', 'PYTHON', 'SECRETS']);

    const rows = postedRows();
    expect(rows.find(row => row.name === 'Python')).to.include({ actionLabel: 'Disable' });
    expect(rows.find(row => row.name === 'Secrets')).to.include({ actionLabel: 'Disable' });
  });

  test('enables a language immediately and sends the whole selection', async () => {
    await message(provider, { command: 'ready' });

    await message(provider, { command: 'toggle', language: 'PYTHON' });

    expect(setStandaloneEnabledLanguages.calledOnceWithExactly(['CPP', 'PYTHON', 'SECRETS'])).to.be.true;
    expect(saved).to.deep.equal(['CPP', 'PYTHON', 'SECRETS']);
    const rows = postedRows();
    expect(rows.map(row => row.name)).to.deep.equal(['C++', 'Secrets', 'Python', 'Shell']);
    expect(rows.find(row => row.name === 'Python')?.actionLabel).to.equal('Disable');
    expect(rows.find(row => row.name === 'Python')?.statusLabel).to.equal('Disabled');
  });

  test('disables a language without waiting for the next status notification', async () => {
    await message(provider, { command: 'ready' });

    await message(provider, { command: 'toggle', language: 'SECRETS' });

    expect(setStandaloneEnabledLanguages.calledOnceWithExactly(['CPP'])).to.be.true;
    expect(postedRows().find(row => row.name === 'Secrets')).to.include({ actionLabel: 'Enable', statusLabel: 'Disabled' });
  });

  test('asks the language server to retry a failed download', async () => {
    await message(provider, { command: 'retry', language: 'CPP' });

    expect(retryLanguageDownload.calledOnceWithExactly('CPP')).to.be.true;
    expect(setStandaloneEnabledLanguages.called).to.be.false;
  });

  test('keeps the current rows when a bound folder reports statuses', async () => {
    await message(provider, { command: 'ready' });
    postMessage.resetHistory();

    provider.applyStatuses('file:///bound-project', [dto('CPP', 'C++', 'ACTIVE', 'ON_DEMAND')]);

    expect(postMessage.called).to.be.false;
    await message(provider, { command: 'toggle', language: 'SECRETS' });
    expect(postedRows().find(row => row.name === 'C++')?.statusLabel).to.equal('Failed');
  });

  test('replaces Installing with Active when the standalone snapshot changes', async () => {
    getPluginStatuses.resolves({
      pluginStatuses: [dto('CPP', 'C++', 'DOWNLOADING', 'ON_DEMAND'), dto('SECRETS', 'Secrets', 'ACTIVE', 'EMBEDDED')]
    });
    await message(provider, { command: 'ready' });
    expect(postedRows().find(row => row.name === 'C++')?.statusLabel).to.equal('Installing...');

    provider.applyStatuses(null, [dto('CPP', 'C++', 'ACTIVE', 'ON_DEMAND'), dto('SECRETS', 'Secrets', 'ACTIVE', 'EMBEDDED')]);

    const rows = postedRows();
    expect(rows.map(row => row.name)).to.deep.equal(['C++', 'Secrets']);
    expect(rows.find(row => row.name === 'C++')).to.include({ statusLabel: 'Active', statusKind: 'active', canRetry: false });
  });

  test('reloads the list when saving the selection fails', async () => {
    await message(provider, { command: 'ready' });
    setStandaloneEnabledLanguages.rejects(new Error('backend unavailable'));

    await message(provider, { command: 'toggle', language: 'PYTHON' });

    expect(listStandaloneLanguages.callCount).to.equal(2);
    expect(getPluginStatuses.callCount).to.equal(2);
  });

  test('shows the saved selection instead of the language server statuses', async () => {
    saved = ['PYTHON'];

    await message(provider, { command: 'ready' });

    const rows = postedRows();
    expect(rows.find(row => row.name === 'Python')).to.include({ actionLabel: 'Disable' });
    expect(rows.find(row => row.name === 'Secrets')).to.include({ actionLabel: 'Enable' });
  });

  test('does not persist a connected-only language', async () => {
    await message(provider, { command: 'ready' });

    await message(provider, { command: 'toggle', language: 'SHELL' });

    expect(setStandaloneEnabledLanguages.called).to.be.false;
    expect(saved).to.be.null;
  });
});

function message(provider: StandaloneModeWebviewProvider, body: { command: string; language?: string }): Promise<void> {
  return (provider as unknown as { handleMessage(body: { command?: string; language?: string }): Promise<void> }).handleMessage(body);
}

function dto(
  language: string,
  pluginName: string,
  state: ExtendedServer.PluginStateDto,
  source: ExtendedServer.ArtifactSourceDto
): ExtendedServer.PluginStatusDto {
  return { language, pluginName, state, source };
}
