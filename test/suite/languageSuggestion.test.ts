/* --------------------------------------------------------------------------------------------
 * SonarLint for VisualStudio Code
 * Copyright (C) SonarSource Sàrl
 * sonarlint@sonarsource.com
 * Licensed under the LGPLv3 License. See LICENSE.txt in the project root for license information.
 * ------------------------------------------------------------------------------------------ */
'use strict';

import { expect } from 'chai';
import {
  decideLanguageSuggestion,
  languageEnablementMessage,
  languageLabel
} from '../../src/standalone/languageSuggestion';

suite('language suggestion', () => {
  test('offers languages that are neither dismissed nor already enabled', () => {
    const decision = decideLanguageSuggestion(['PYTHON', 'JS', 'PYTHON', ''], ['KOTLIN'], ['SECRETS', 'TEXT', 'JS']);

    expect(decision.toOffer).to.deep.equal(['PYTHON']);
    expect(decision.nextEnabled).to.deep.equal(['JS', 'PYTHON', 'SECRETS', 'TEXT']);
    expect(decision.nextDismissed).to.deep.equal(['KOTLIN', 'PYTHON']);
  });

  test('offers nothing when every language was dismissed or is already enabled', () => {
    const decision = decideLanguageSuggestion(['PYTHON', 'JS'], ['PYTHON'], ['JS', 'SECRETS']);

    expect(decision.toOffer).to.deep.equal([]);
    expect(decision.nextEnabled).to.deep.equal(['JS', 'SECRETS']);
    expect(decision.nextDismissed).to.deep.equal(['PYTHON']);
  });

  test('unions several languages into the enabled and dismissed sets', () => {
    const decision = decideLanguageSuggestion(['GO', 'PHP'], [], ['TEXT', 'SECRETS']);

    expect(decision.toOffer).to.deep.equal(['GO', 'PHP']);
    expect(decision.nextEnabled).to.deep.equal(['GO', 'PHP', 'SECRETS', 'TEXT']);
    expect(decision.nextDismissed).to.deep.equal(['GO', 'PHP']);
  });

  test('describes one language as this language', () => {
    expect(languageLabel('JS')).to.equal('JavaScript');
    expect(languageEnablementMessage(['PYTHON'])).to.equal(
      'We detected the usage of Python. Would you like to enable this language for analysis?'
    );
  });

  test('describes several languages as these languages, without an Oxford comma', () => {
    expect(languageEnablementMessage(['JS', 'JAVA'])).to.equal(
      'We detected the usage of Java and JavaScript. Would you like to enable these languages for analysis?'
    );
    expect(languageEnablementMessage(['PYTHON', 'JS', 'GO'])).to.equal(
      'We detected the usage of Go, JavaScript and Python. Would you like to enable these languages for analysis?'
    );
  });
});
