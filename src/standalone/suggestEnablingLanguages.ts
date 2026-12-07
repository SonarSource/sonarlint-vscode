/* --------------------------------------------------------------------------------------------
 * SonarLint for VisualStudio Code
 * Copyright (C) SonarSource Sàrl
 * sonarlint@sonarsource.com
 * Licensed under the LGPLv3 License. See LICENSE.txt in the project root for license information.
 * ------------------------------------------------------------------------------------------ */
'use strict';

import * as vscode from 'vscode';
import { SonarLintExtendedLanguageClient } from '../lsp/client';
import { ExtendedClient, ExtendedServer } from '../lsp/protocol';
import {
  ARTIFACT_SOURCE_BY_ORDINAL,
  PLUGIN_STATE_BY_ORDINAL,
  resolveEnumValue
} from '../plugin/pluginStatusPanel';
import { logToSonarLintOutput } from '../util/logging';
import { decideLanguageSuggestion, languageEnablementMessage } from './languageSuggestion';
import { languagesEnabledByStatuses, StandaloneLanguageStatus } from './standaloneMode';
import { StandaloneModeWebviewProvider } from './standaloneModeWebviewProvider';

const DISMISSED_LANGUAGE_SUGGESTIONS_KEY = 'SonarLint.DismissedLanguageSuggestions';
const ENABLE_ACTION = 'Enable';
const DONT_ASK_AGAIN_ACTION = "Don't ask again";

export async function handleSuggestEnablingLanguages(
  context: vscode.ExtensionContext,
  client: SonarLintExtendedLanguageClient,
  provider: StandaloneModeWebviewProvider | undefined,
  params: ExtendedClient.SuggestEnablingLanguagesParams
): Promise<void> {
  const dismissed = readDismissed(context);
  const enabled = await readEnabledLanguages(client, provider);
  if (enabled === undefined) {
    return;
  }
  const decision = decideLanguageSuggestion(params?.languages ?? [], dismissed, enabled);
  if (decision.toOffer.length === 0) {
    return;
  }
  const choice = await vscode.window.showInformationMessage(
    languageEnablementMessage(decision.toOffer),
    ENABLE_ACTION,
    DONT_ASK_AGAIN_ACTION
  );
  if (choice === ENABLE_ACTION) {
    await enableSuggestedLanguages(context, client, provider, decision.toOffer, decision.nextDismissed);
    return;
  }
  if (choice === DONT_ASK_AGAIN_ACTION) {
    await context.globalState.update(DISMISSED_LANGUAGE_SUGGESTIONS_KEY, decision.nextDismissed);
  }
}

async function enableSuggestedLanguages(
  context: vscode.ExtensionContext,
  client: SonarLintExtendedLanguageClient,
  provider: StandaloneModeWebviewProvider | undefined,
  toOffer: readonly string[],
  nextDismissed: readonly string[]
): Promise<void> {
  const enabled = await readEnabledLanguages(client, provider);
  if (enabled === undefined) {
    logToSonarLintOutput('Could not enable suggested languages because the current selection is unknown');
    return;
  }
  const nextEnabled = decideLanguageSuggestion(toOffer, [], enabled).nextEnabled;
  try {
    await client.setEnabledLanguages(nextEnabled);
  } catch (error) {
    logToSonarLintOutput(`Could not enable suggested languages: ${String(error)}`);
    return;
  }
  provider?.rememberEnabled(toOffer);
  await context.globalState.update(DISMISSED_LANGUAGE_SUGGESTIONS_KEY, [...nextDismissed]);
}

function readDismissed(context: vscode.ExtensionContext): string[] {
  const stored = context.globalState.get<string[]>(DISMISSED_LANGUAGE_SUGGESTIONS_KEY, []);
  return Array.isArray(stored) ? stored.filter(language => typeof language === 'string') : [];
}

async function readEnabledLanguages(
  client: SonarLintExtendedLanguageClient,
  provider: StandaloneModeWebviewProvider | undefined
): Promise<string[] | undefined> {
  if (provider?.hasLoadedCatalog()) {
    return provider.currentEnabledLanguages();
  }
  try {
    const [catalog, statuses] = await Promise.all([client.listStandaloneLanguages(), client.getPluginStatuses(null)]);
    return [
      ...languagesEnabledByStatuses(
        (statuses?.pluginStatuses ?? []).map(toStandaloneStatus),
        new Set(catalog?.languages ?? [])
      )
    ].sort();
  } catch (error) {
    logToSonarLintOutput(`Could not read the standalone language selection: ${String(error)}`);
    return undefined;
  }
}

function toStandaloneStatus(status: ExtendedServer.PluginStatusDto): StandaloneLanguageStatus {
  return {
    language: status.language,
    name: status.pluginName,
    state: resolveEnumValue(status.state, PLUGIN_STATE_BY_ORDINAL),
    source: resolveEnumValue(status.source, ARTIFACT_SOURCE_BY_ORDINAL)
  };
}
