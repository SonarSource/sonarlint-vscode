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
import { ContextManager } from '../../src/contextManager';
import { BindingService } from '../../src/connected/binding';

const HOTSPOTS_AVAILABLE_CONTEXT_KEY = 'sonarqube.hotspotsAvailable';

suite('Hotspots availability context', () => {
  let executeCommand: sinon.SinonStub;

  function lastContextValue() {
    const calls = executeCommand
      .getCalls()
      .filter(call => call.args[0] === 'setContext' && call.args[1] === HOTSPOTS_AVAILABLE_CONTEXT_KEY);
    return calls[calls.length - 1]?.args[2];
  }

  setup(() => {
    executeCommand = sinon.stub(VSCode.commands, 'executeCommand').resolves(undefined);
  });

  teardown(() => {
    sinon.restore();
  });

  test('Should hide the hotspots UI when the language server reports them unavailable', () => {
    ContextManager.instance.setHotspotsAvailableContext(false);

    expect(lastContextValue()).to.be.false;
  });

  test('Should show the hotspots UI again when they are available', () => {
    ContextManager.instance.setHotspotsAvailableContext(false);
    ContextManager.instance.setHotspotsAvailableContext(true);

    expect(lastContextValue()).to.be.true;
  });

  test('Should reset the context on deactivation', () => {
    ContextManager.instance.setHotspotsAvailableContext(false);

    ContextManager.instance.resetAllContexts();

    expect(lastContextValue()).to.be.undefined;
  });

  test('Should keep the context when the other contexts are initialized again', () => {
    sinon.stub(BindingService, 'instance').get(() => ({ bindingStatePerFolder: () => new Map() }) as unknown as BindingService);
    sinon.stub(ContextManager.instance, 'setGetStartedViewContext');
    sinon.stub(ContextManager.instance, 'initializeIdeLabsContext');
    ContextManager.instance.setHotspotsAvailableContext(false);

    ContextManager.instance.initializeContext({} as VSCode.ExtensionContext);

    expect(lastContextValue()).to.be.false;
  });
});
