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
import { ExtendedClient } from '../../src/lsp/protocol';
import * as standaloneLanguages from '../../src/settings/standaloneLanguages';
import { StandaloneModeWebviewProvider } from '../../src/standalone/standaloneModeWebviewProvider';
import { handleSuggestEnablingLanguages } from '../../src/standalone/suggestEnablingLanguages';

const DISMISSED_KEY = 'SonarLint.DismissedLanguageSuggestions';

suite('suggest enabling languages', () => {
  let showInformationMessage: sinon.SinonStub;
  let saved: string[] | null;

  setup(() => {
    saved = null;
    sinon.stub(standaloneLanguages, 'getStandaloneEnabledLanguages').callsFake(() => saved);
    sinon.stub(standaloneLanguages, 'saveStandaloneEnabledLanguages').callsFake(async languages => {
      saved = [...languages];
    });
    showInformationMessage = sinon.stub(vscode.window, 'showInformationMessage');
  });

  teardown(() => {
    sinon.restore();
  });

  test('unions a dismissal into the value stored when the prompt is answered', async () => {
    const dismissed = new Map<string, string[]>([[DISMISSED_KEY, []]]);
    const { resolveChoice, shown } = deferChoice();
    showInformationMessage.callsFake(() => {
      shown.resolve();
      return shown.choice;
    });

    const pending = handleSuggestEnablingLanguages(
      contextFor(dismissed),
      clientReturning([{ language: 'SECRETS', state: 'ACTIVE' }]),
      undefined,
      suggestion(['PYTHON'])
    );
    await shown.opened;
    dismissed.set(DISMISSED_KEY, ['JS']);
    resolveChoice("Don't ask again");
    await pending;

    expect(dismissed.get(DISMISSED_KEY)).to.deep.equal(['JS', 'PYTHON']);
  });

  test('enabling unions the offer into the current selection and the dismissal saved meanwhile', async () => {
    const dismissed = new Map<string, string[]>([[DISMISSED_KEY, []]]);
    const statuses = [{ language: 'SECRETS', state: 'ACTIVE' }];
    const client = clientReturning(statuses);
    const { resolveChoice, shown } = deferChoice();
    showInformationMessage.callsFake(() => {
      shown.resolve();
      return shown.choice;
    });

    const pending = handleSuggestEnablingLanguages(contextFor(dismissed), client, undefined, suggestion(['PYTHON']));
    await shown.opened;
    statuses.push({ language: 'TEXT', state: 'ACTIVE' });
    dismissed.set(DISMISSED_KEY, ['JS']);
    resolveChoice('Enable');
    await pending;

    expect(client.setStandaloneEnabledLanguages.calledOnceWithExactly(['PYTHON', 'SECRETS', 'TEXT'])).to.be.true;
    expect(saved).to.deep.equal(['PYTHON', 'SECRETS', 'TEXT']);
    expect(client.listStandaloneLanguages.called).to.be.true;
    expect(dismissed.get(DISMISSED_KEY)).to.deep.equal(['JS', 'PYTHON']);
  });

  test('names the suggested languages from their enum values and saves their keys', async () => {
    const dismissed = new Map<string, string[]>([[DISMISSED_KEY, []]]);
    const client = clientReturning([{ language: 'SECRETS', state: 'ACTIVE' }]);
    client.listStandaloneLanguages.resolves({
      languages: [
        { language: 16, key: 'JAVA', name: 'Java' },
        { language: 18, key: 'JS', name: 'JavaScript' },
        { language: 27, key: 'PYTHON', name: 'Python' }
      ]
    });
    showInformationMessage.resolves("Don't ask again");

    await handleSuggestEnablingLanguages(contextFor(dismissed), client, undefined, {
      configurationScopeId: 'file:///app',
      languages: [18, 16],
      trigger: 'PROJECT_FILES'
    });

    expect(showInformationMessage.firstCall.args[0]).to.equal(
      'We detected the usage of Java and JavaScript. Would you like to enable these languages for analysis?'
    );
    expect(dismissed.get(DISMISSED_KEY)).to.deep.equal(['JAVA', 'JS']);
  });

  test('opens the Standalone Mode view without enabling or dismissing the languages', async () => {
    const dismissed = new Map<string, string[]>([[DISMISSED_KEY, []]]);
    const client = clientReturning([{ language: 'SECRETS', state: 'ACTIVE' }]);
    const executeCommand = sinon.stub(vscode.commands, 'executeCommand').resolves();
    showInformationMessage.resolves('Manage languages');

    await handleSuggestEnablingLanguages(contextFor(dismissed), client, undefined, suggestion(['PYTHON']));

    expect(showInformationMessage.firstCall.args.slice(1)).to.deep.equal(['Enable', 'Manage languages', "Don't ask again"]);
    expect(executeCommand.calledOnceWithExactly('SonarLint.StandaloneMode.focus')).to.be.true;
    expect(client.setStandaloneEnabledLanguages.called).to.be.false;
    expect(dismissed.get(DISMISSED_KEY)).to.deep.equal([]);
  });

  test('does nothing when the standalone catalog is unknown', async () => {
    const dismissed = new Map<string, string[]>([[DISMISSED_KEY, []]]);
    const client = clientReturning([{ language: 'SECRETS', state: 'ACTIVE' }]);
    client.listStandaloneLanguages.resolves({ languages: [] });

    await handleSuggestEnablingLanguages(contextFor(dismissed), client, undefined, suggestion(['PYTHON']));

    expect(showInformationMessage.called).to.be.false;
    expect(client.setStandaloneEnabledLanguages.called).to.be.false;
    expect(saved).to.be.null;
  });

  test('builds on the saved selection rather than on the language server statuses', async () => {
    saved = ['GO'];
    const dismissed = new Map<string, string[]>([[DISMISSED_KEY, []]]);
    const client = clientReturning([{ language: 'SECRETS', state: 'ACTIVE' }]);
    client.listStandaloneLanguages.resolves({ languages: catalogOf('GO', 'PYTHON', 'SECRETS') });
    showInformationMessage.resolves('Enable');

    await handleSuggestEnablingLanguages(contextFor(dismissed), client, undefined, suggestion(['PYTHON']));

    expect(client.setStandaloneEnabledLanguages.calledOnceWithExactly(['GO', 'PYTHON'])).to.be.true;
    expect(saved).to.deep.equal(['GO', 'PYTHON']);
  });

  test('prefers the saved selection over the one cached by the standalone view', async () => {
    saved = ['GO', 'JS'];
    const dismissed = new Map<string, string[]>([[DISMISSED_KEY, []]]);
    const client = clientReturning([]);
    const provider = {
      hasLoadedCatalog: () => true,
      currentEnabledLanguages: () => ['SECRETS'],
      rememberEnabled: () => undefined
    } as unknown as StandaloneModeWebviewProvider;
    showInformationMessage.resolves('Enable');

    await handleSuggestEnablingLanguages(contextFor(dismissed), client, provider, suggestion(['PYTHON']));

    expect(client.setStandaloneEnabledLanguages.calledOnceWithExactly(['GO', 'JS', 'PYTHON'])).to.be.true;
  });
});

function suggestion(languages: string[]): ExtendedClient.SuggestEnablingLanguagesParams {
  return { configurationScopeId: 'file:///app', languages, trigger: 'PROJECT_FILES' };
}

function contextFor(dismissed: Map<string, string[]>): vscode.ExtensionContext {
  return {
    globalState: {
      get: (key: string, defaultValue?: string[]) => {
        const value = dismissed.get(key);
        return value ? [...value] : defaultValue;
      },
      update: async (key: string, value: string[]) => {
        dismissed.set(key, [...value]);
      }
    }
  } as unknown as vscode.ExtensionContext;
}

function catalogOf(...keys: string[]) {
  return keys.map(key => ({ language: key, key, name: key }));
}

function clientReturning(statuses: Array<{ language: string; state: string }>) {
  return {
    listStandaloneLanguages: sinon.stub().resolves({ languages: catalogOf('PYTHON', 'JS', 'SECRETS', 'TEXT') }),
    getPluginStatuses: sinon.stub().callsFake(async () => ({
      pluginStatuses: statuses.map(status => ({
        language: status.language,
        pluginName: status.language,
        state: status.state,
        source: 'EMBEDDED'
      }))
    })),
    setStandaloneEnabledLanguages: sinon.stub().resolves()
  } as unknown as SonarLintExtendedLanguageClient & {
    listStandaloneLanguages: sinon.SinonStub;
    setStandaloneEnabledLanguages: sinon.SinonStub;
  };
}

function deferChoice() {
  let resolveChoice: (choice: string) => void = () => undefined;
  const choice = new Promise<string>(resolve => {
    resolveChoice = resolve;
  });
  let resolveOpened: () => void = () => undefined;
  const opened = new Promise<void>(resolve => {
    resolveOpened = resolve;
  });
  return { resolveChoice, shown: { choice, opened, resolve: resolveOpened } };
}
