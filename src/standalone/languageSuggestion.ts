/* --------------------------------------------------------------------------------------------
 * SonarLint for VisualStudio Code
 * Copyright (C) SonarSource Sàrl
 * sonarlint@sonarsource.com
 * Licensed under the LGPLv3 License. See LICENSE.txt in the project root for license information.
 * ------------------------------------------------------------------------------------------ */
'use strict';

import { compareLabels } from './standaloneMode';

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

export function languageLabel(language: string): string {
  return LANGUAGE_LABELS[language] ?? language;
}

/**
 * Same wording as IntelliJ: one language uses "this language", several use "these languages".
 */
export function languageEnablementMessage(languages: readonly string[]): string {
  const names = languages
    .map(languageLabel)
    .sort(compareLabels);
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
  return [...new Set([...current, ...added.filter(language => language)])].sort(compareLabels);
}
