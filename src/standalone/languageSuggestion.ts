/* --------------------------------------------------------------------------------------------
 * SonarLint for VisualStudio Code
 * Copyright (C) SonarSource Sàrl
 * sonarlint@sonarsource.com
 * Licensed under the LGPLv3 License. See LICENSE.txt in the project root for license information.
 * ------------------------------------------------------------------------------------------ */
'use strict';

import { compareLabels } from './standaloneMode';

/**
 * Same wording as IntelliJ: one language uses "this language", several use "these languages".
 */
export function languageEnablementMessage(languageNames: readonly string[]): string {
  const names = [...languageNames].sort(compareLabels);
  const detected =
    names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
  const languageWord = names.length > 1 ? 'these languages' : 'this language';
  return `We detected the usage of ${detected}. Would you like to enable ${languageWord} for analysis?`;
}

/**
 * Languages to offer are those not already dismissed and not already enabled.
 */
export function languagesToOffer(
  suggested: readonly string[],
  dismissed: readonly string[],
  enabled: readonly string[]
): string[] {
  const excluded = new Set([...dismissed, ...enabled]);
  return [...new Set(suggested)].filter(language => language && !excluded.has(language));
}

export function unionSorted(current: readonly string[], added: readonly string[]): string[] {
  return [...new Set([...current, ...added.filter(Boolean)])].sort(compareLabels);
}
