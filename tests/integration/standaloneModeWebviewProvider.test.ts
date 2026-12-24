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
import { SonarLintExtendedLanguageClient } from '../../src/lsp/client';
import { ExtendedServer } from '../../src/lsp/protocol';
import * as standaloneLanguages from '../../src/settings/standaloneLanguages';
import { STANDALONE_DISCLAIMER, StandaloneRow } from '../../src/standalone/standaloneMode';
import { StandaloneModeWebviewProvider } from '../../src/standalone/standaloneModeWebviewProvider';

type Message = { command: 'show'; rows: StandaloneRow[] } | { command: 'error' };

/** The part of a webview view the provider uses, driven by the tests. */
class FakeWebviewView {
  readonly posted: Message[] = [];
  private receive: (message: unknown) => unknown = () => undefined;
  private dispose: () => void = () => undefined;
  readonly webview = {
    options: {} as vscode.WebviewOptions,
    html: '',
    cspSource: 'vscode-resource:',
    asWebviewUri: (uri: vscode.Uri) => uri,
    postMessage: async (message: Message) => {
      this.posted.push(message);
      return true;
    },
    onDidReceiveMessage: (
      listener: (message: unknown) => unknown,
      _thisArg?: unknown,
      disposables?: vscode.Disposable[]
    ) => {
      this.receive = listener;
      const subscription = new vscode.Disposable(() => undefined);
      disposables?.push(subscription);
      return subscription;
    }
  };
  readonly onDidDispose = (listener: () => void, _thisArg?: unknown, disposables?: vscode.Disposable[]) => {
    this.dispose = listener;
    const subscription = new vscode.Disposable(() => undefined);
    disposables?.push(subscription);
    return subscription;
  };

  async send(message: unknown): Promise<void> {
    await this.receive(message);
  }

  close(): void {
    this.dispose();
  }

  get lastRows(): StandaloneRow[] {
    const last = this.posted.at(-1);
    return last?.command === 'show' ? last.rows : [];
  }

  asView(): vscode.WebviewView {
    return this as unknown as vscode.WebviewView;
  }
}

suite('Standalone mode view', function () {
  this.timeout(15_000);

  let listStandaloneLanguages: sinon.SinonStub;
  let getPluginStatuses: sinon.SinonStub;
  let retryLanguageDownload: sinon.SinonStub;
  let saveSelection: sinon.SinonStub;
  let provider: StandaloneModeWebviewProvider;
  let view: FakeWebviewView;
  let saved: string[] | null;
  let subscriptions: vscode.Disposable[];

  setup(() => {
    saved = null;
    sinon.stub(standaloneLanguages, 'getStandaloneEnabledLanguages').callsFake(() => saved);
    saveSelection = sinon.stub(standaloneLanguages, 'saveStandaloneEnabledLanguages').callsFake(async languages => {
      saved = [...languages];
    });
    listStandaloneLanguages = sinon.stub().resolves({
      languages: ['CPP', 'PYTHON', 'SECRETS'].map(language => ({ language, name: language }))
    });
    getPluginStatuses = sinon.stub().resolves({
      pluginStatuses: [
        dto('PYTHON', 'Python', 'DISABLED', 'EMBEDDED'),
        dto('SECRETS', 'Secrets', 'ACTIVE', 'EMBEDDED'),
        dto('CPP', 'C++', 'FAILED', 'ON_DEMAND'),
        dto('SHELL', 'Shell', 'PREMIUM', 'EMBEDDED')
      ]
    });
    retryLanguageDownload = sinon.stub().resolves();
    subscriptions = [];
    const context = {
      extensionUri: vscode.Uri.file(process.cwd()),
      subscriptions
    } as unknown as vscode.ExtensionContext;
    provider = new StandaloneModeWebviewProvider(context, {
      listStandaloneLanguages,
      getPluginStatuses,
      retryLanguageDownload
    });
    view = new FakeWebviewView();
  });

  teardown(() => sinon.restore());

  function open(): void {
    provider.resolveWebviewView(view.asView(), {} as vscode.WebviewViewResolveContext, {} as vscode.CancellationToken);
  }

  async function ready(): Promise<void> {
    open();
    await view.send({ command: 'ready' });
  }

  test('scopes the resources of the view and renders its page with the disclaimer', () => {
    open();

    expect(view.webview.options.enableScripts).to.be.true;
    expect(view.webview.options.localResourceRoots?.map(root => root.path.split('/').pop())).to.deep.equal([
      'webview-ui',
      'styles'
    ]);
    expect(view.webview.html).to.contain(STANDALONE_DISCLAIMER);
    expect(view.webview.html).to.not.contain('{{');
  });

  test('posts nothing until the view is ready', async () => {
    open();
    provider.applyStatuses(null, [dto('CPP', 'C++', 'ACTIVE', 'ON_DEMAND')]);
    provider.refreshSelection();

    expect(view.posted).to.deep.equal([]);
  });

  test('loads the standalone statuses and posts the rows', async () => {
    await ready();

    expect(getPluginStatuses.calledOnceWithExactly(null)).to.be.true;
    const rows = view.lastRows;
    expect(rows.map(row => row.name)).to.deep.equal(['C++', 'Secrets', 'Python', 'Shell']);
    expect(rows.find(row => row.name === 'Python')).to.include({ actionLabel: 'Enable', statusLabel: 'Disabled' });
    expect(rows.find(row => row.name === 'Secrets')).to.include({
      actionLabel: 'Disable',
      statusLabel: 'Active',
      statusKind: 'active'
    });
    expect(rows.find(row => row.name === 'C++')).to.include({
      actionLabel: 'Disable',
      statusLabel: 'Failed',
      statusKind: 'failed'
    });
    expect(rows.find(row => row.name === 'Shell')).to.include({
      actionLabel: null,
      statusLabel: 'Only with Cloud or Server',
      statusKind: 'muted'
    });
  });

  test('posts an error instead of an empty list when the languages cannot be loaded', async () => {
    listStandaloneLanguages.rejects(new Error('backend unavailable'));

    await ready();

    expect(view.posted).to.deep.equal([{ command: 'error' }]);
  });

  test('ignores a load that finishes after a newer one', async () => {
    const first = deferred();
    listStandaloneLanguages.onFirstCall().returns(first.promise);
    open();
    const firstLoad = view.send({ command: 'ready' });

    await view.send({ command: 'ready' });
    first.resolve({ languages: [{ language: 'JAVA', name: 'Java' }] });
    await firstLoad;

    expect(view.posted).to.have.length(1);
    expect(view.lastRows.map(row => row.name)).to.deep.equal(['C++', 'Secrets', 'Python', 'Shell']);
  });

  test('ignores a load that finishes after the view is disposed, and loads again for a new view', async () => {
    const pending = deferred();
    listStandaloneLanguages.onFirstCall().returns(pending.promise);
    open();
    const load = view.send({ command: 'ready' });

    view.close();
    pending.resolve({ languages: [] });
    await load;

    expect(view.posted).to.deep.equal([]);
    provider.applyStatuses(null, [dto('CPP', 'C++', 'ACTIVE', 'ON_DEMAND')]);
    expect(view.posted).to.deep.equal([]);

    view = new FakeWebviewView();
    await ready();
    expect(view.lastRows).to.have.length(4);
  });

  test('forgets the languages when the view is disposed', async () => {
    await ready();
    view.close();
    view.posted.length = 0;

    provider.applyStatuses(null, [dto('CPP', 'C++', 'ACTIVE', 'ON_DEMAND')]);
    provider.refreshSelection();

    expect(view.posted).to.deep.equal([]);
  });

  test('registers its subscriptions in the subscriptions of the extension', () => {
    open();

    expect(subscriptions).to.have.length(2);
  });

  test('ignores messages that are not valid', async () => {
    await ready();
    view.posted.length = 0;

    await view.send(undefined);
    await view.send({ command: 'toggle' });
    await view.send({ command: 'toggle', language: 42 });
    await view.send({ command: 'retry' });
    await view.send({ command: 'retry', language: '' });
    await view.send({ command: 'unknown' });

    expect(view.posted).to.deep.equal([]);
    expect(saveSelection.called).to.be.false;
    expect(retryLanguageDownload.called).to.be.false;
  });

  test('enables a language immediately and saves the whole selection once', async () => {
    await ready();

    await view.send({ command: 'toggle', language: 'PYTHON' });

    expect(saveSelection.calledOnceWithExactly(['CPP', 'PYTHON', 'SECRETS'])).to.be.true;
    expect(saved).to.deep.equal(['CPP', 'PYTHON', 'SECRETS']);
    const rows = view.lastRows;
    expect(rows.map(row => row.name)).to.deep.equal(['C++', 'Secrets', 'Python', 'Shell']);
    expect(rows.find(row => row.name === 'Python')).to.include({ actionLabel: 'Disable', statusLabel: 'Disabled' });
  });

  test('disables a language without waiting for the next status notification', async () => {
    await ready();

    await view.send({ command: 'toggle', language: 'SECRETS' });

    expect(saveSelection.calledOnceWithExactly(['CPP'])).to.be.true;
    expect(view.lastRows.find(row => row.name === 'Secrets')).to.include({
      actionLabel: 'Enable',
      statusLabel: 'Disabled'
    });
  });

  test('saves rapid toggles one after the other', async () => {
    await ready();
    const firstSave = deferred();
    saveSelection.onFirstCall().callsFake(async languages => {
      await firstSave.promise;
      saved = [...languages];
    });

    const first = view.send({ command: 'toggle', language: 'PYTHON' });
    const second = view.send({ command: 'toggle', language: 'SECRETS' });
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(saveSelection.callCount).to.equal(1);
    firstSave.resolve(undefined);
    await Promise.all([first, second]);

    expect(saveSelection.args.map(args => args[0])).to.deep.equal([['CPP', 'PYTHON', 'SECRETS'], ['CPP', 'PYTHON']]);
    expect(saved).to.deep.equal(['CPP', 'PYTHON']);
  });

  test('rolls the view back to the saved selection when saving fails', async () => {
    await ready();
    saveSelection.rejects(new Error('settings are read-only'));

    await view.send({ command: 'toggle', language: 'PYTHON' });

    expect(view.lastRows.find(row => row.name === 'Python')).to.include({ actionLabel: 'Enable' });
    await view.send({ command: 'toggle', language: 'SECRETS' });
    expect(saveSelection.callCount).to.equal(2);
  });

  test('does not persist a connected-only language', async () => {
    await ready();

    await view.send({ command: 'toggle', language: 'SHELL' });

    expect(saveSelection.called).to.be.false;
    expect(saved).to.be.null;
  });

  test('retries the download of a failed language once until the next statuses', async () => {
    await ready();
    expect(view.lastRows.find(row => row.name === 'C++')?.canRetry).to.be.true;

    await view.send({ command: 'retry', language: 'CPP' });
    await view.send({ command: 'retry', language: 'CPP' });

    expect(retryLanguageDownload.calledOnceWithExactly('CPP')).to.be.true;
    expect(view.lastRows.find(row => row.name === 'C++')?.canRetry).to.be.false;

    provider.applyStatuses(null, [dto('CPP', 'C++', 'FAILED', 'ON_DEMAND')]);
    expect(view.lastRows.find(row => row.name === 'C++')?.canRetry).to.be.true;
    await view.send({ command: 'retry', language: 'CPP' });
    expect(retryLanguageDownload.callCount).to.equal(2);
  });

  test('gives the Retry button back when the retry notification cannot be sent', async () => {
    await ready();
    retryLanguageDownload.rejects(new Error('connection lost'));

    await view.send({ command: 'retry', language: 'CPP' });

    expect(view.lastRows.find(row => row.name === 'C++')?.canRetry).to.be.true;
    retryLanguageDownload.resolves();
    await view.send({ command: 'retry', language: 'CPP' });
    expect(retryLanguageDownload.callCount).to.equal(2);
    expect(view.lastRows.find(row => row.name === 'C++')?.canRetry).to.be.false;
  });

  test('does not retry a language that is not failed, disabled or connected-only', async () => {
    saved = ['CPP', 'SECRETS'];
    await ready();

    await view.send({ command: 'retry', language: 'SECRETS' });
    await view.send({ command: 'retry', language: 'PYTHON' });
    await view.send({ command: 'retry', language: 'SHELL' });
    await view.send({ command: 'retry', language: 'UNKNOWN' });
    await view.send({ command: 'toggle', language: 'CPP' });
    await view.send({ command: 'retry', language: 'CPP' });

    expect(retryLanguageDownload.called).to.be.false;
  });

  test('does not retry before the view is ready', async () => {
    open();

    await view.send({ command: 'retry', language: 'CPP' });

    expect(retryLanguageDownload.called).to.be.false;
  });

  test('shows the saved selection instead of the language server statuses', async () => {
    saved = ['PYTHON'];

    await ready();

    expect(view.lastRows.find(row => row.name === 'Python')).to.include({ actionLabel: 'Disable' });
    expect(view.lastRows.find(row => row.name === 'Secrets')).to.include({ actionLabel: 'Enable' });
  });

  test('follows the setting when it changes elsewhere', async () => {
    await ready();

    saved = ['PYTHON'];
    provider.refreshSelection();

    expect(view.lastRows.find(row => row.name === 'Python')).to.include({ actionLabel: 'Disable' });
    expect(view.lastRows.find(row => row.name === 'Secrets')).to.include({ actionLabel: 'Enable' });
    expect(view.lastRows.map(row => row.name)).to.deep.equal(['C++', 'Secrets', 'Python', 'Shell']);
  });

  test('keeps the current rows when a bound folder reports statuses', async () => {
    await ready();
    view.posted.length = 0;

    provider.applyStatuses('file:///bound-project', [dto('CPP', 'C++', 'ACTIVE', 'ON_DEMAND')]);

    expect(view.posted).to.deep.equal([]);
  });

  test('replaces Installing with Active when the standalone snapshot changes', async () => {
    getPluginStatuses.resolves({
      pluginStatuses: [dto('CPP', 'C++', 'DOWNLOADING', 'ON_DEMAND'), dto('SECRETS', 'Secrets', 'ACTIVE', 'EMBEDDED')]
    });
    await ready();
    expect(view.lastRows.find(row => row.name === 'C++')?.statusLabel).to.equal('Installing...');

    provider.applyStatuses(null, [dto('CPP', 'C++', 'ACTIVE', 'ON_DEMAND'), dto('SECRETS', 'Secrets', 'ACTIVE', 'EMBEDDED')]);

    expect(view.lastRows.map(row => row.name)).to.deep.equal(['C++', 'Secrets']);
    expect(view.lastRows.find(row => row.name === 'C++')).to.include({ statusLabel: 'Active', statusKind: 'active' });
  });
});

suite('Standalone language retry notification', () => {
  test('client sends the language name to the language server', async () => {
    const sendNotification = sinon.stub().resolves();

    await SonarLintExtendedLanguageClient.prototype.retryLanguageDownload.call({ sendNotification } as never, 'CPP');

    expect(sendNotification.calledOnceWithExactly(ExtendedServer.RetryLanguageDownload.type, { language: 'CPP' })).to.be
      .true;
  });
});

function deferred() {
  let resolve!: (value: unknown) => void;
  const promise = new Promise(res => {
    resolve = res;
  });
  return { promise, resolve };
}

function dto(
  language: string,
  pluginName: string,
  state: ExtendedServer.PluginStateDto,
  source: ExtendedServer.ArtifactSourceDto
): ExtendedServer.PluginStatusDto {
  return { language, pluginName, state, source };
}
