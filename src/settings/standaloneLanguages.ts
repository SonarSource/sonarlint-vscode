/* --------------------------------------------------------------------------------------------
 * SonarLint for VisualStudio Code
 * Copyright (C) SonarSource Sàrl
 * sonarlint@sonarsource.com
 * Licensed under the LGPLv3 License. See LICENSE.txt in the project root for license information.
 * ------------------------------------------------------------------------------------------ */
'use strict';

import * as vscode from 'vscode';
import { getSonarLintConfiguration } from './settings';

export const STANDALONE_ENABLED_LANGUAGES = 'standaloneEnabledLanguages';

/**
 * The languages the user chose to analyze in standalone mode, or `null` when the user never chose.
 * The language server owns the default languages and applies them when it receives `null`.
 */
export function getStandaloneEnabledLanguages(): string[] | null {
  const languages = getSonarLintConfiguration().get<string[] | null>(STANDALONE_ENABLED_LANGUAGES, null);
  return Array.isArray(languages) ? languages.filter(language => typeof language === 'string') : null;
}

export async function saveStandaloneEnabledLanguages(languages: readonly string[]): Promise<void> {
  await getSonarLintConfiguration().update(STANDALONE_ENABLED_LANGUAGES, [...languages], vscode.ConfigurationTarget.Global);
}
