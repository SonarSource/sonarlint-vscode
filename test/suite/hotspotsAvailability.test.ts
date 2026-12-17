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
import { HOTSPOTS_AVAILABLE_CONTEXT_KEY, HotspotsAvailability } from '../../src/hotspot/hotspotsAvailability';
import { code2ProtocolConverter } from '../../src/util/uri';

suite('Hotspots availability', () => {
  const FOLDER_A = folder('/workspace/a', 0);
  const FOLDER_B = folder('/workspace/b', 1);

  let executeCommand: sinon.SinonStub;

  function folder(path: string, index: number): VSCode.WorkspaceFolder {
    return { uri: VSCode.Uri.file(path), name: path, index };
  }

  function scopeIdOf(workspaceFolder: VSCode.WorkspaceFolder) {
    return code2ProtocolConverter(workspaceFolder.uri);
  }

  function lastContextValue() {
    const contextCalls = executeCommand
      .getCalls()
      .filter(call => call.args[0] === 'setContext' && call.args[1] === HOTSPOTS_AVAILABLE_CONTEXT_KEY);
    return contextCalls[contextCalls.length - 1]?.args[2];
  }

  setup(() => {
    executeCommand = sinon.stub(VSCode.commands, 'executeCommand').resolves(undefined);
  });

  teardown(() => {
    sinon.restore();
  });

  test('Should be available until the language server tells otherwise', async () => {
    const availability = new HotspotsAvailability(() => [FOLDER_A]);

    await availability.updateContext();

    expect(availability.isAvailable()).to.be.true;
    expect(lastContextValue()).to.be.true;
  });

  test('Should hide hotspots when the only folder is reported unavailable', async () => {
    const availability = new HotspotsAvailability(() => [FOLDER_A]);

    await availability.update({ configurationScopeId: scopeIdOf(FOLDER_A), available: false });

    expect(availability.isAvailable()).to.be.false;
    expect(lastContextValue()).to.be.false;
  });

  test('Should show hotspots again when the folder flips back to available', async () => {
    const availability = new HotspotsAvailability(() => [FOLDER_A]);

    await availability.update({ configurationScopeId: scopeIdOf(FOLDER_A), available: false });
    await availability.update({ configurationScopeId: scopeIdOf(FOLDER_A), available: true });

    expect(lastContextValue()).to.be.true;
  });

  test('Should show hotspots while another folder has not been reported unavailable', async () => {
    const availability = new HotspotsAvailability(() => [FOLDER_A, FOLDER_B]);

    await availability.update({ configurationScopeId: scopeIdOf(FOLDER_A), available: false });

    expect(lastContextValue()).to.be.true;
  });

  test('Should hide hotspots when every folder is reported unavailable', async () => {
    const availability = new HotspotsAvailability(() => [FOLDER_A, FOLDER_B]);

    await availability.update({ configurationScopeId: scopeIdOf(FOLDER_A), available: false });
    await availability.update({ configurationScopeId: scopeIdOf(FOLDER_B), available: false });

    expect(lastContextValue()).to.be.false;
  });

  test('Should ignore the root scope, which is never a workspace folder', async () => {
    const availability = new HotspotsAvailability(() => [FOLDER_A]);

    await availability.update({ configurationScopeId: '<root>', available: false });

    expect(lastContextValue()).to.be.true;
  });

  test('Should not let an unavailable sub-project hide the hotspots of its folder', async () => {
    const availability = new HotspotsAvailability(() => [FOLDER_A]);

    await availability.update({ configurationScopeId: 'file:///workspace/a/sub/', available: false });

    expect(lastContextValue()).to.be.true;
  });

  test('Should show hotspots when a sub-project is available although its folder is not', async () => {
    const availability = new HotspotsAvailability(() => [FOLDER_A]);

    await availability.update({ configurationScopeId: scopeIdOf(FOLDER_A), available: false });
    await availability.update({ configurationScopeId: 'file:///workspace/a/sub/', available: true });

    expect(lastContextValue()).to.be.true;
  });

  test('Should hide hotspots when an available folder is removed', async () => {
    const folders = [FOLDER_A, FOLDER_B];
    const availability = new HotspotsAvailability(() => folders);
    await availability.update({ configurationScopeId: scopeIdOf(FOLDER_A), available: true });
    await availability.update({ configurationScopeId: scopeIdOf(FOLDER_B), available: false });

    folders.splice(0, 1);
    await availability.onDidChangeWorkspaceFolders({ added: [], removed: [FOLDER_A] });

    expect(lastContextValue()).to.be.false;
  });

  test('Should forget the sub-projects of a removed folder', async () => {
    const folders = [FOLDER_A, FOLDER_B];
    const availability = new HotspotsAvailability(() => folders);
    await availability.update({ configurationScopeId: scopeIdOf(FOLDER_A), available: false });
    await availability.update({ configurationScopeId: `${scopeIdOf(FOLDER_A)}/sub/`, available: true });
    await availability.update({ configurationScopeId: scopeIdOf(FOLDER_B), available: false });

    folders.splice(0, 1);
    await availability.onDidChangeWorkspaceFolders({ added: [], removed: [FOLDER_A] });

    expect(lastContextValue()).to.be.false;
  });

  test('Should hide hotspots without any workspace folder', async () => {
    const availability = new HotspotsAvailability(() => []);

    await availability.updateContext();

    expect(lastContextValue()).to.be.false;
  });
});
