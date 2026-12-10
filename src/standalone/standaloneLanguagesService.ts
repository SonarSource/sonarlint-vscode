/* --------------------------------------------------------------------------------------------
 * SonarLint for VisualStudio Code
 * Copyright (C) SonarSource Sàrl
 * sonarlint@sonarsource.com
 * Licensed under the LGPLv3 License. See LICENSE.txt in the project root for license information.
 * ------------------------------------------------------------------------------------------ */
'use strict';

import { SonarLintExtendedLanguageClient } from '../lsp/client';
import { getStandaloneEnabledLanguages, saveStandaloneEnabledLanguages } from '../settings/standaloneLanguages';
import { StandaloneLanguageList } from './standaloneMode';

/** What loading the standalone languages needs from the language client. */
export type StandaloneLanguagesClient = Pick<
  SonarLintExtendedLanguageClient,
  'listStandaloneLanguages' | 'getPluginStatuses'
>;

/**
 * Loads the standalone catalog, the plugin statuses of the folder-less scope and the saved selection together.
 */
export async function loadStandaloneLanguages(client: StandaloneLanguagesClient): Promise<StandaloneLanguageList> {
  const [catalog, statuses] = await Promise.all([client.listStandaloneLanguages(), client.getPluginStatuses(null)]);
  return StandaloneLanguageList.load({
    catalog: catalog?.languages ?? [],
    statuses: statuses?.pluginStatuses ?? [],
    selection: getStandaloneEnabledLanguages()
  });
}

/**
 * Saves the enabled languages of the list in the user settings.
 * The language server is told by the configuration listener, which is the only sender of the notification.
 */
export async function saveStandaloneLanguages(languages: StandaloneLanguageList): Promise<void> {
  await saveStandaloneEnabledLanguages(languages.enabledLanguages());
}
