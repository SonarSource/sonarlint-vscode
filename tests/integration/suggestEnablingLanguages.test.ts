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
import { ExtendedClient } from '../../src/lsp/protocol';
import * as standaloneLanguages from '../../src/settings/standaloneLanguages';
import { handleSuggestEnablingLanguages } from '../../src/standalone/suggestEnablingLanguages';
import { Commands } from '../../src/util/commands';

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
      suggestion(['PYTHON'])
    );
    await shown.opened;
    dismissed.set(DISMISSED_KEY, ['JS']);
    resolveChoice("Don't ask again");
    await pending;

    expect(dismissed.get(DISMISSED_KEY)).to.deep.equal(['JS', 'PYTHON']);
  });

  test('enabling saves the default languages and the offer, and dismisses the offer', async () => {
    const dismissed = new Map<string, string[]>([[DISMISSED_KEY, []]]);
    const client = clientReturning([
      { language: 'SECRETS', state: 'ACTIVE' },
      { language: 'TEXT', state: 'ACTIVE' }
    ]);
    showInformationMessage.resolves('Enable');

    await handleSuggestEnablingLanguages(contextFor(dismissed), client, suggestion(['PYTHON']));

    expect(saved).to.deep.equal(['PYTHON', 'SECRETS', 'TEXT']);
    expect(dismissed.get(DISMISSED_KEY)).to.deep.equal(['PYTHON']);
    expect(client.listStandaloneLanguages.calledOnce).to.be.true;
  });

  test('enabling builds on the selection saved while the prompt was open', async () => {
    const dismissed = new Map<string, string[]>([[DISMISSED_KEY, []]]);
    const client = clientReturning([{ language: 'SECRETS', state: 'ACTIVE' }]);
    const { resolveChoice, shown } = deferChoice();
    showInformationMessage.callsFake(() => {
      shown.resolve();
      return shown.choice;
    });

    const pending = handleSuggestEnablingLanguages(contextFor(dismissed), client, suggestion(['PYTHON']));
    await shown.opened;
    saved = ['GO'];
    resolveChoice('Enable');
    await pending;

    expect(saved).to.deep.equal(['GO', 'PYTHON']);
  });

  test('names the suggested languages from the catalog and saves their identifiers', async () => {
    const dismissed = new Map<string, string[]>([[DISMISSED_KEY, []]]);
    const client = clientReturning([{ language: 'SECRETS', state: 'ACTIVE' }]);
    client.listStandaloneLanguages.resolves({
      languages: [
        { language: 'JAVA', name: 'Java' },
        { language: 'JS', name: 'JavaScript' },
        { language: 'PYTHON', name: 'Python' }
      ]
    });
    showInformationMessage.resolves("Don't ask again");

    await handleSuggestEnablingLanguages(contextFor(dismissed), client, suggestion(['JS', 'JAVA']));

    expect(showInformationMessage.firstCall.args[0]).to.equal(
      'We detected the usage of Java and JavaScript. Would you like to enable these languages for analysis?'
    );
    expect(dismissed.get(DISMISSED_KEY)).to.deep.equal(['JAVA', 'JS']);
  });

  test('describes a single language as this language', async () => {
    showInformationMessage.resolves(undefined);

    await handleSuggestEnablingLanguages(
      contextFor(new Map()),
      clientReturning([{ language: 'SECRETS', state: 'ACTIVE' }]),
      suggestion(['PYTHON'])
    );

    expect(showInformationMessage.firstCall.args[0]).to.equal(
      'We detected the usage of PYTHON. Would you like to enable this language for analysis?'
    );
  });

  test('opens the Standalone Mode view without enabling or dismissing the languages', async () => {
    const dismissed = new Map<string, string[]>([[DISMISSED_KEY, []]]);
    const client = clientReturning([{ language: 'SECRETS', state: 'ACTIVE' }]);
    const executeCommand = sinon.stub(vscode.commands, 'executeCommand').resolves();
    showInformationMessage.resolves('Manage languages');

    await handleSuggestEnablingLanguages(contextFor(dismissed), client, suggestion(['PYTHON']));

    expect(showInformationMessage.firstCall.args.slice(1)).to.deep.equal([
      'Enable',
      'Manage languages',
      "Don't ask again"
    ]);
    expect(executeCommand.calledOnceWithExactly(Commands.FOCUS_STANDALONE_MODE_VIEW)).to.be.true;
    expect(saved).to.be.null;
    expect(dismissed.get(DISMISSED_KEY)).to.deep.equal([]);
  });

  test('neither enables nor dismisses when the notification is closed without a choice', async () => {
    const dismissed = new Map<string, string[]>([[DISMISSED_KEY, []]]);
    showInformationMessage.resolves(undefined);

    await handleSuggestEnablingLanguages(
      contextFor(dismissed),
      clientReturning([{ language: 'SECRETS', state: 'ACTIVE' }]),
      suggestion(['PYTHON'])
    );

    expect(saved).to.be.null;
    expect(dismissed.get(DISMISSED_KEY)).to.deep.equal([]);
  });

  test('asks again after the notification was closed without a choice', async () => {
    showInformationMessage.resolves(undefined);
    const context = contextFor(new Map());
    const client = clientReturning([{ language: 'SECRETS', state: 'ACTIVE' }]);

    await handleSuggestEnablingLanguages(context, client, suggestion(['PYTHON']));
    await handleSuggestEnablingLanguages(context, client, suggestion(['PYTHON']));

    expect(showInformationMessage.calledTwice).to.be.true;
  });

  test('does nothing when no language is suggested', async () => {
    const client = clientReturning([]);

    await handleSuggestEnablingLanguages(contextFor(new Map()), client, suggestion([]));

    expect(client.listStandaloneLanguages.called).to.be.false;
    expect(client.getPluginStatuses.called).to.be.false;
    expect(showInformationMessage.called).to.be.false;
  });

  test('does nothing when the standalone catalog is unknown', async () => {
    const client = clientReturning([{ language: 'SECRETS', state: 'ACTIVE' }]);
    client.listStandaloneLanguages.resolves({ languages: [] });

    await handleSuggestEnablingLanguages(contextFor(new Map()), client, suggestion(['PYTHON']));

    expect(showInformationMessage.called).to.be.false;
    expect(saved).to.be.null;
  });

  test('does nothing when the selection cannot be read', async () => {
    const client = clientReturning([]);
    client.getPluginStatuses.rejects(new Error('boom'));

    await handleSuggestEnablingLanguages(contextFor(new Map()), client, suggestion(['PYTHON']));

    expect(showInformationMessage.called).to.be.false;
    expect(saved).to.be.null;
  });

  test('builds on the saved selection without asking for the statuses', async () => {
    saved = ['GO'];
    const dismissed = new Map<string, string[]>([[DISMISSED_KEY, []]]);
    const client = clientReturning([{ language: 'SECRETS', state: 'ACTIVE' }]);
    client.listStandaloneLanguages.resolves({ languages: catalogOf('GO', 'PYTHON', 'SECRETS') });
    showInformationMessage.resolves('Enable');

    await handleSuggestEnablingLanguages(contextFor(dismissed), client, suggestion(['PYTHON']));

    expect(saved).to.deep.equal(['GO', 'PYTHON']);
    expect(client.getPluginStatuses.called).to.be.false;
  });

  test('does not suggest languages that are already enabled', async () => {
    saved = ['PYTHON', 'JS'];
    const client = clientReturning([]);

    await handleSuggestEnablingLanguages(contextFor(new Map()), client, suggestion(['PYTHON', 'JS']));

    expect(showInformationMessage.called).to.be.false;
  });

  test('does not suggest languages that are enabled by default', async () => {
    const client = clientReturning([{ language: 'PYTHON', state: 'ACTIVE' }]);

    await handleSuggestEnablingLanguages(contextFor(new Map()), client, suggestion(['PYTHON']));

    expect(showInformationMessage.called).to.be.false;
  });

  test('does not suggest languages that were dismissed', async () => {
    const client = clientReturning([]);

    await handleSuggestEnablingLanguages(
      contextFor(new Map([[DISMISSED_KEY, ['PYTHON', 'JS']]])),
      client,
      suggestion(['PYTHON', 'JS'])
    );

    expect(client.listStandaloneLanguages.called).to.be.false;
    expect(showInformationMessage.called).to.be.false;
  });

  test('suggests only what is neither enabled nor dismissed', async () => {
    saved = ['JS'];
    const client = clientReturning([]);
    showInformationMessage.resolves(undefined);

    await handleSuggestEnablingLanguages(
      contextFor(new Map([[DISMISSED_KEY, ['PHP']]])),
      client,
      suggestion(['PYTHON', 'JS', 'PHP', ''])
    );

    expect(showInformationMessage.calledOnce).to.be.true;
    expect(showInformationMessage.firstCall.args[0]).to.contain('PYTHON').and.not.contain('JS').and.not.contain('PHP');
  });

  test('offers a language once when two folders detect it at the same time', async () => {
    const { resolveChoice, shown } = deferChoice();
    showInformationMessage.callsFake(() => {
      shown.resolve();
      return shown.choice;
    });
    const context = contextFor(new Map());
    const client = clientReturning([{ language: 'SECRETS', state: 'ACTIVE' }]);

    const first = handleSuggestEnablingLanguages(context, client, suggestion(['PYTHON']));
    const second = handleSuggestEnablingLanguages(context, client, suggestion(['PYTHON']));
    await shown.opened;
    resolveChoice("Don't ask again");
    await Promise.all([first, second]);

    expect(showInformationMessage.calledOnce).to.be.true;
  });

  test('offers the other languages while one of them is already being offered', async () => {
    const { resolveChoice, shown } = deferChoice();
    showInformationMessage.onFirstCall().callsFake(() => {
      shown.resolve();
      return shown.choice;
    });
    showInformationMessage.onSecondCall().resolves(undefined);
    const context = contextFor(new Map());
    const client = clientReturning([{ language: 'SECRETS', state: 'ACTIVE' }]);

    const first = handleSuggestEnablingLanguages(context, client, suggestion(['PYTHON']));
    await shown.opened;
    await handleSuggestEnablingLanguages(context, client, suggestion(['PYTHON', 'JS']));
    resolveChoice(undefined);
    await first;

    expect(showInformationMessage.secondCall.args[0]).to.contain('JS').and.not.contain('PYTHON');
  });

  test('keeps both dismissals when two prompts are answered back to back', async () => {
    const dismissed = new Map<string, string[]>([[DISMISSED_KEY, []]]);
    showInformationMessage.resolves("Don't ask again");
    const client = clientReturning([{ language: 'SECRETS', state: 'ACTIVE' }]);
    const context = contextFor(dismissed, true);

    await Promise.all([
      handleSuggestEnablingLanguages(context, client, suggestion(['PYTHON'])),
      handleSuggestEnablingLanguages(context, client, suggestion(['JS']))
    ]);

    expect(dismissed.get(DISMISSED_KEY)).to.deep.equal(['JS', 'PYTHON']);
  });
});

function suggestion(languages: string[]): ExtendedClient.SuggestEnablingLanguagesParams {
  return { configurationScopeId: 'file:///app', languages, trigger: 'PROJECT_FILES' };
}

/**
 * @param slowUpdate whether writes take a while, so that overlapping writes would lose one of them
 */
function contextFor(dismissed: Map<string, string[]>, slowUpdate = false): vscode.ExtensionContext {
  return {
    globalState: {
      get: (key: string, defaultValue?: string[]) => {
        const value = dismissed.get(key);
        return value ? [...value] : defaultValue;
      },
      update: async (key: string, value: string[]) => {
        if (slowUpdate) {
          await new Promise(resolve => setTimeout(resolve, 5));
        }
        dismissed.set(key, [...value]);
      }
    }
  } as unknown as vscode.ExtensionContext;
}

function catalogOf(...languages: string[]) {
  return languages.map(language => ({ language, name: language }));
}

function clientReturning(statuses: Array<{ language: string; state: string }>) {
  return {
    listStandaloneLanguages: sinon.stub().resolves({ languages: catalogOf('PYTHON', 'JS', 'PHP', 'SECRETS', 'TEXT') }),
    getPluginStatuses: sinon.stub().callsFake(async () => ({
      pluginStatuses: statuses.map(status => ({
        language: status.language,
        pluginName: status.language,
        state: status.state,
        source: 'EMBEDDED'
      }))
    }))
  };
}

function deferChoice() {
  let resolveChoice: (choice: string | undefined) => void = () => undefined;
  const choice = new Promise<string | undefined>(resolve => {
    resolveChoice = resolve;
  });
  let resolveOpened: () => void = () => undefined;
  const opened = new Promise<void>(resolve => {
    resolveOpened = resolve;
  });
  return { resolveChoice, shown: { choice, opened, resolve: resolveOpened } };
}
