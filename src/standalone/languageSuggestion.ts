/* --------------------------------------------------------------------------------------------
 * SonarLint for VisualStudio Code
 * Copyright (C) SonarSource Sàrl
 * sonarlint@sonarsource.com
 * Licensed under the LGPLv3 License. See LICENSE.txt in the project root for license information.
 * ------------------------------------------------------------------------------------------ */
'use strict';

/**
 * Labels match org.sonarsource.sonarlint.core.client.utils.Language, which is what IntelliJ shows.
 */
const LANGUAGE_LABELS: Record<string, string> = {
  ABAP: 'ABAP',
  APEX: 'Apex',
  C: 'C',
  CPP: 'C++',
  CS: 'C#',
  CSS: 'CSS',
  OBJC: 'Objective-C',
  COBOL: 'COBOL',
  HTML: 'HTML',
  IPYTHON: 'IPython Notebooks',
  JAVA: 'Java',
  JCL: 'JCL',
  JS: 'JavaScript',
  KOTLIN: 'Kotlin',
  PHP: 'PHP',
  PLI: 'PL/I',
  PLSQL: 'PL/SQL',
  PYTHON: 'Python',
  RPG: 'RPG',
  RUBY: 'Ruby',
  RUST: 'Rust',
  SCALA: 'Scala',
  SECRETS: 'Secrets',
  TEXT: 'Text',
  SWIFT: 'Swift',
  TSQL: 'T-SQL',
  TS: 'TypeScript',
  JSP: 'JSP',
  VBNET: 'VB.NET',
  XML: 'XML',
  YAML: 'YAML',
  JSON: 'JSON',
  GO: 'Go',
  CLOUDFORMATION: 'CloudFormation',
  DOCKER: 'Docker',
  KUBERNETES: 'Kubernetes',
  TERRAFORM: 'Terraform',
  AZURERESOURCEMANAGER: 'AzureResourceManager',
  ANSIBLE: 'Ansible',
  GITHUBACTIONS: 'GitHub Actions',
  SHELL: 'Shell',
  AZUREPIPELINES: 'Azure Pipelines'
};

export interface LanguageSuggestionDecision {
  toOffer: string[];
  nextEnabled: string[];
  nextDismissed: string[];
}

export function languageLabel(language: string): string {
  return LANGUAGE_LABELS[language] ?? language;
}

/**
 * Same wording as IntelliJ: one language uses "this language", several use "these languages".
 */
export function languageEnablementMessage(languages: readonly string[]): string {
  const names = languages
    .map(languageLabel)
    .sort((left, right) => left.localeCompare(right, undefined, { sensitivity: 'base' }));
  const detected =
    names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
  const languageWord = names.length > 1 ? 'these languages' : 'this language';
  return `We detected the usage of ${detected}. Would you like to enable ${languageWord} for analysis?`;
}

/**
 * Languages to offer are those not already dismissed and not already enabled.
 * Enabling or dismissing the offer unions those languages into the saved sets.
 */
export function decideLanguageSuggestion(
  suggested: readonly string[],
  dismissed: readonly string[],
  enabled: readonly string[]
): LanguageSuggestionDecision {
  const dismissedSet = new Set(dismissed);
  const enabledSet = new Set(enabled);
  const seen = new Set<string>();
  const toOffer: string[] = [];
  for (const language of suggested) {
    if (!language || seen.has(language) || dismissedSet.has(language) || enabledSet.has(language)) {
      continue;
    }
    seen.add(language);
    toOffer.push(language);
  }
  return {
    toOffer,
    nextEnabled: sortedUnion(enabledSet, toOffer),
    nextDismissed: sortedUnion(dismissedSet, toOffer)
  };
}

function sortedUnion(current: ReadonlySet<string>, added: readonly string[]): string[] {
  const next = new Set(current);
  for (const language of added) {
    if (language) {
      next.add(language);
    }
  }
  return [...next].sort((left, right) => left.localeCompare(right, undefined, { sensitivity: 'base' }));
}
