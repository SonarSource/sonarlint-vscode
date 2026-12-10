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
import { getStandaloneEnabledLanguages } from '../settings/standaloneLanguages';
import { logToSonarLintOutput } from '../util/logging';
import { languageEnablementMessage, languagesToOffer, unionSorted } from './languageSuggestion';
import { compareLabels, StandaloneLanguageList } from './standaloneMode';
import {
  loadStandaloneLanguages,
  StandaloneModeWebviewProvider,
  updateStandaloneEnabledLanguages
} from './standaloneModeWebviewProvider';

const DISMISSED_LANGUAGE_SUGGESTIONS_KEY = 'SonarLint.DismissedLanguageSuggestions';
const ENABLE_ACTION = 'Enable';
const MANAGE_LANGUAGES_ACTION = 'Manage languages';
const DONT_ASK_AGAIN_ACTION = "Don't ask again";
const OPEN_STANDALONE_MODE_VIEW_COMMAND = 'SonarLint.StandaloneMode.focus';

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
  const suggested = await readSuggestedLanguages(client, params?.languages ?? []);
  const toOffer = languagesToOffer(
    suggested.map(language => language.language),
    dismissed,
    enabled
  );
  if (toOffer.length === 0) {
    return;
  }
  const choice = await vscode.window.showInformationMessage(
    languageEnablementMessage(namesOf(toOffer, suggested)),
    ENABLE_ACTION,
    MANAGE_LANGUAGES_ACTION,
    DONT_ASK_AGAIN_ACTION
  );
  if (choice === ENABLE_ACTION) {
    await enableSuggestedLanguages(context, client, provider, toOffer);
    return;
  }
  if (choice === MANAGE_LANGUAGES_ACTION) {
    await vscode.commands.executeCommand(OPEN_STANDALONE_MODE_VIEW_COMMAND);
    return;
  }
  if (choice === DONT_ASK_AGAIN_ACTION) {
    await rememberDismissed(context, toOffer);
  }
}

async function enableSuggestedLanguages(
  context: vscode.ExtensionContext,
  client: SonarLintExtendedLanguageClient,
  provider: StandaloneModeWebviewProvider | undefined,
  toOffer: readonly string[]
): Promise<void> {
  const enabled = await readEnabledLanguages(client, provider);
  if (enabled === undefined) {
    logToSonarLintOutput('Could not enable suggested languages because the current selection is unknown');
    return;
  }
  const nextEnabled = unionSorted(enabled, toOffer);
  try {
    await updateStandaloneEnabledLanguages(client, nextEnabled);
  } catch (error) {
    logToSonarLintOutput(`Could not enable suggested languages: ${String(error)}`);
    return;
  }
  provider?.rememberEnabled(nextEnabled);
  await rememberDismissed(context, toOffer);
}

/**
 * Union the languages into the dismissal stored now. A prompt that was already open must not
 * overwrite a dismissal saved by another prompt from the snapshot it took before being shown.
 */
async function rememberDismissed(context: vscode.ExtensionContext, languages: readonly string[]): Promise<void> {
  await context.globalState.update(DISMISSED_LANGUAGE_SUGGESTIONS_KEY, unionSorted(readDismissed(context), languages));
}

/**
 * The catalog tells the label of each suggested language.
 */
async function readSuggestedLanguages(
  client: SonarLintExtendedLanguageClient,
  languages: readonly string[]
): Promise<ExtendedServer.StandaloneLanguage[]> {
  try {
    const catalog = (await client.listStandaloneLanguages())?.languages ?? [];
    return catalog.filter(entry => languages.includes(entry.language));
  } catch (error) {
    logToSonarLintOutput(`Could not read the standalone languages to suggest: ${String(error)}`);
    return [];
  }
}

function namesOf(
  identifiers: readonly string[],
  languages: readonly ExtendedServer.StandaloneLanguage[]
): string[] {
  return identifiers.map(identifier => languages.find(entry => entry.language === identifier)?.name ?? identifier);
}

function readDismissed(context: vscode.ExtensionContext): string[] {
  const stored = context.globalState.get<string[]>(DISMISSED_LANGUAGE_SUGGESTIONS_KEY, []);
  return Array.isArray(stored) ? stored.filter(language => typeof language === 'string') : [];
}

async function readEnabledLanguages(
  client: SonarLintExtendedLanguageClient,
  provider: StandaloneModeWebviewProvider | undefined
): Promise<string[] | undefined> {
  // The user settings are the source of truth: they may have been edited since the view last loaded.
  const saved = getStandaloneEnabledLanguages();
  if (saved) {
    return [...saved].sort(compareLabels);
  }
  if (provider?.hasLoadedCatalog()) {
    return provider.currentEnabledLanguages();
  }
  try {
    const languages = new StandaloneLanguageList();
    await loadStandaloneLanguages(client, languages);
    // Without a catalog the selection is unknown: reporting it as empty would make "Enable" overwrite it.
    return languages.hasCatalog() ? languages.currentEnabled() : undefined;
  } catch (error) {
    logToSonarLintOutput(`Could not read the standalone language selection: ${String(error)}`);
    return undefined;
  }
}
