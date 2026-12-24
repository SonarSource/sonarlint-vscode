/* --------------------------------------------------------------------------------------------
 * SonarLint for VisualStudio Code
 * Copyright (C) SonarSource Sàrl
 * sonarlint@sonarsource.com
 * Licensed under the LGPLv3 License. See LICENSE.txt in the project root for license information.
 * ------------------------------------------------------------------------------------------ */

'use strict';

import { expect } from 'chai';
import * as sinon from 'sinon';
import * as VSCode from 'vscode';
import { Commands } from '../../src/util/commands';
import { DONT_ASK_AGAIN_ACTION, showDismissibleWarning } from '../../src/util/showMessage';

suite('Dismissible warning', () => {
  const ID = 'hotspotsMigration.test';
  const TEXT = 'Hotspots are deprecated, ask an administrator to run the migration.';
  const DOCS_URL = 'https://docs.example.com/hotspots-migration';

  function inMemoryState(initial: Record<string, unknown> = {}): VSCode.Memento {
    const values = { ...initial };
    return {
      keys: () => Object.keys(values),
      get: (key: string, defaultValue?: unknown) => (key in values ? values[key] : defaultValue),
      update: async (key: string, value: unknown) => {
        values[key] = value;
      }
    } as unknown as VSCode.Memento;
  }

  teardown(() => {
    sinon.restore();
  });

  test('Should offer Learn more and Don\'t Ask Again when a docs URL is given', async () => {
    const showWarning = sinon.stub(VSCode.window, 'showWarningMessage').resolves(undefined);

    await showDismissibleWarning(inMemoryState(), ID, TEXT, DOCS_URL);

    expect(showWarning.calledOnceWithExactly(TEXT, 'Learn more', DONT_ASK_AGAIN_ACTION)).to.be.true;
  });

  test('Should offer only Don\'t Ask Again without a docs URL', async () => {
    const showWarning = sinon.stub(VSCode.window, 'showWarningMessage').resolves(undefined);

    await showDismissibleWarning(inMemoryState(), ID, TEXT);

    expect(showWarning.calledOnceWithExactly(TEXT, DONT_ASK_AGAIN_ACTION)).to.be.true;
  });

  test('Should open the docs when Learn more is chosen, without dismissing', async () => {
    sinon.stub(VSCode.window, 'showWarningMessage').resolves('Learn more' as unknown as VSCode.MessageItem);
    const executeCommand = sinon.stub(VSCode.commands, 'executeCommand').resolves(undefined);
    const state = inMemoryState();

    await showDismissibleWarning(state, ID, TEXT, DOCS_URL);

    expect(executeCommand.calledOnce).to.be.true;
    expect(executeCommand.firstCall.args[0]).to.equal(Commands.OPEN_BROWSER);
    expect((executeCommand.firstCall.args[1] as VSCode.Uri).toString()).to.equal(DOCS_URL);
    expect(state.get<boolean>(ID)).to.be.undefined;
  });

  test('Should remember the dismissal under the given id only', async () => {
    sinon.stub(VSCode.window, 'showWarningMessage').resolves(DONT_ASK_AGAIN_ACTION as unknown as VSCode.MessageItem);
    const state = inMemoryState();

    await showDismissibleWarning(state, ID, TEXT, DOCS_URL);

    expect(state.get<boolean>(ID)).to.be.true;
    expect(state.get<boolean>('another.id')).to.be.undefined;
  });

  test('Should neither open the docs nor dismiss when the message is closed without a choice', async () => {
    sinon.stub(VSCode.window, 'showWarningMessage').resolves(undefined);
    const executeCommand = sinon.stub(VSCode.commands, 'executeCommand').resolves(undefined);
    const state = inMemoryState();

    await showDismissibleWarning(state, ID, TEXT, DOCS_URL);

    expect(executeCommand.called).to.be.false;
    expect(state.get<boolean>(ID)).to.be.undefined;
  });

  test('Should not show the message once dismissed, but still show a different id', async () => {
    const showWarning = sinon.stub(VSCode.window, 'showWarningMessage').resolves(undefined);
    const state = inMemoryState({ [ID]: true });

    await showDismissibleWarning(state, ID, TEXT, DOCS_URL);
    expect(showWarning.called).to.be.false;

    await showDismissibleWarning(state, 'another.id', TEXT, DOCS_URL);
    expect(showWarning.calledOnce).to.be.true;
  });

  test('Should not show a second message for an id that is already on screen', async () => {
    let answer: (value: unknown) => void = () => undefined;
    const showWarning = sinon.stub(VSCode.window, 'showWarningMessage').returns(
      new Promise(resolve => {
        answer = resolve;
      }) as Thenable<VSCode.MessageItem | undefined>
    );
    const state = inMemoryState();

    const first = showDismissibleWarning(state, ID, TEXT, DOCS_URL);
    await showDismissibleWarning(state, ID, TEXT, DOCS_URL);
    expect(showWarning.calledOnce).to.be.true;

    answer(undefined);
    await first;
    await showDismissibleWarning(state, ID, TEXT, DOCS_URL);
    expect(showWarning.calledTwice).to.be.true;
  });
});
