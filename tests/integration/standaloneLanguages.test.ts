/* --------------------------------------------------------------------------------------------
 * SonarLint for VisualStudio Code
 * Copyright (C) SonarSource Sàrl
 * sonarlint@sonarsource.com
 * Licensed under the LGPLv3 License. See LICENSE.txt in the project root for license information.
 * ------------------------------------------------------------------------------------------ */
'use strict';

import { expect } from 'chai';
import * as sinon from 'sinon';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type * as vscode from 'vscode';
import {
  affectsStandaloneEnabledLanguages,
  parseStandaloneEnabledLanguages
} from '../../src/settings/standaloneLanguages';

suite('standaloneLanguages', () => {
  suite('parseStandaloneEnabledLanguages', () => {
    test('is null when the user never chose', () => {
      expect(parseStandaloneEnabledLanguages(null)).to.be.null;
      expect(parseStandaloneEnabledLanguages(undefined)).to.be.null;
    });

    test('is an empty list when the user disabled every language', () => {
      expect(parseStandaloneEnabledLanguages([])).to.deep.equal([]);
    });

    test('keeps the chosen languages', () => {
      expect(parseStandaloneEnabledLanguages(['JAVA', 'PYTHON'])).to.deep.equal(['JAVA', 'PYTHON']);
    });

    test('is null when the value is not an array', () => {
      expect(parseStandaloneEnabledLanguages('JAVA')).to.be.null;
      expect(parseStandaloneEnabledLanguages({ JAVA: true })).to.be.null;
      expect(parseStandaloneEnabledLanguages(42)).to.be.null;
    });

    test('drops entries that are not strings', () => {
      expect(parseStandaloneEnabledLanguages(['JAVA', 1, null, {}, ['JS'], 'TS'])).to.deep.equal(['JAVA', 'TS']);
    });

    test('drops empty strings', () => {
      expect(parseStandaloneEnabledLanguages(['', 'JAVA'])).to.deep.equal(['JAVA']);
      expect(parseStandaloneEnabledLanguages([''])).to.deep.equal([]);
    });
  });

  suite('affectsStandaloneEnabledLanguages', () => {
    test('checks the sonarlint.standaloneEnabledLanguages key', () => {
      const affectsConfiguration = sinon.stub().callsFake((key: string) => key === 'sonarlint.standaloneEnabledLanguages');
      const event = { affectsConfiguration } as unknown as vscode.ConfigurationChangeEvent;

      expect(affectsStandaloneEnabledLanguages(event)).to.be.true;
      expect(affectsConfiguration.calledOnceWith('sonarlint.standaloneEnabledLanguages')).to.be.true;
    });

    test('is false when another setting changed', () => {
      const event = { affectsConfiguration: () => false } as unknown as vscode.ConfigurationChangeEvent;

      expect(affectsStandaloneEnabledLanguages(event)).to.be.false;
    });
  });

  suite('integration and E2E test user settings', () => {
    function readLanguages(userdir: string): unknown {
      const file = path.resolve(__dirname, '..', '..', '..', userdir, 'User', 'settings.json');
      // settings.json allows comments: drop whole-line comments
      const json = fs.readFileSync(file, 'utf-8').replaceAll(/^\s*\/\/.*$/gm, '');
      return JSON.parse(json)['sonarlint.standaloneEnabledLanguages'];
    }

    test('enable the same standalone languages', () => {
      const integrationTests = readLanguages('tests/userdir');
      expect(integrationTests).to.be.an('array').that.is.not.empty;
      expect(readLanguages('tests/e2e/userdir')).to.deep.equal(integrationTests);
    });
  });
});
