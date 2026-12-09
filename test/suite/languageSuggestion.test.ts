/* --------------------------------------------------------------------------------------------
 * SonarLint for VisualStudio Code
 * Copyright (C) SonarSource Sàrl
 * sonarlint@sonarsource.com
 * Licensed under the LGPLv3 License. See LICENSE.txt in the project root for license information.
 * ------------------------------------------------------------------------------------------ */
'use strict';

import { expect } from 'chai';
import {
  languageEnablementMessage,
  languageLabel,
  languagesToOffer,
  unionSorted
} from '../../src/standalone/languageSuggestion';

suite('language suggestion', () => {
  test('offers languages that are neither dismissed nor already enabled', () => {
    expect(languagesToOffer(['PYTHON', 'JS', 'PYTHON', ''], ['KOTLIN'], ['SECRETS', 'TEXT', 'JS'])).to.deep.equal([
      'PYTHON'
    ]);
  });

  test('offers nothing when every language was dismissed or is already enabled', () => {
    expect(languagesToOffer(['PYTHON', 'JS'], ['PYTHON'], ['JS', 'SECRETS'])).to.deep.equal([]);
  });

  test('keeps the order of the suggested languages', () => {
    expect(languagesToOffer(['PHP', 'GO'], [], ['TEXT', 'SECRETS'])).to.deep.equal(['PHP', 'GO']);
  });

  test('unions languages into a saved set, sorted and without blanks or duplicates', () => {
    expect(unionSorted(['TEXT', 'SECRETS'], ['PHP', 'GO', 'TEXT', ''])).to.deep.equal(['GO', 'PHP', 'SECRETS', 'TEXT']);
    expect(unionSorted([], [])).to.deep.equal([]);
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
