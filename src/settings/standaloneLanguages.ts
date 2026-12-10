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
 * Interprets the raw setting value: `null` (never chosen, or not an array) is distinct from `[]` (nothing enabled).
 * Entries that are not non-empty strings are dropped.
 */
export function parseStandaloneEnabledLanguages(raw: unknown): string[] | null {
  if (!Array.isArray(raw)) {
    return null;
  }
  return raw.filter((language): language is string => typeof language === 'string' && language.length > 0);
}

/**
 * The languages the user chose to analyze in standalone mode, or `null` when the user never chose.
 * The language server owns the default languages and applies them when it receives `null`.
 */
export function getStandaloneEnabledLanguages(): string[] | null {
  return parseStandaloneEnabledLanguages(getSonarLintConfiguration().get<unknown>(STANDALONE_ENABLED_LANGUAGES, null));
}

export async function saveStandaloneEnabledLanguages(languages: readonly string[]): Promise<void> {
  await getSonarLintConfiguration().update(STANDALONE_ENABLED_LANGUAGES, [...languages], vscode.ConfigurationTarget.Global);
}

export function affectsStandaloneEnabledLanguages(event: vscode.ConfigurationChangeEvent): boolean {
  return event.affectsConfiguration(`sonarlint.${STANDALONE_ENABLED_LANGUAGES}`);
}
