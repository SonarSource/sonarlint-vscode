/* --------------------------------------------------------------------------------------------
 * SonarLint for VisualStudio Code
 * Copyright (C) SonarSource Sàrl
 * sonarlint@sonarsource.com
 * Licensed under the LGPLv3 License. See LICENSE.txt in the project root for license information.
 * ------------------------------------------------------------------------------------------ */
'use strict';

import * as vscode from 'vscode';
import { ExtendedClient, ExtendedServer } from '../lsp/protocol';
import { getStandaloneEnabledLanguages, saveStandaloneEnabledLanguages } from '../settings/standaloneLanguages';
import { Commands } from '../util/commands';
import { logToSonarLintOutput } from '../util/logging';
import { StandaloneLanguagesClient } from './standaloneLanguagesService';
import { compareLabels, StandaloneLanguageList } from './standaloneMode';

const DISMISSED_LANGUAGE_SUGGESTIONS_KEY = 'SonarLint.DismissedLanguageSuggestions';
const ENABLE_ACTION = 'Enable';
const MANAGE_LANGUAGES_ACTION = 'Manage languages';
const DONT_ASK_AGAIN_ACTION = "Don't ask again";

/** Languages being offered right now, so that two folders detecting the same language ask once. */
const offeredLanguages = new Set<string>();

/** Persistence writes run one after the other: each reads the value left by the previous one. */
let persistence: Promise<void> = Promise.resolve();

export async function handleSuggestEnablingLanguages(
  context: vscode.ExtensionContext,
  client: StandaloneLanguagesClient,
  params: ExtendedClient.SuggestEnablingLanguagesParams
): Promise<void> {
  const dismissed = readDismissed(context);
  const claimed = [...new Set(params?.languages ?? [])].filter(
    language => language && !offeredLanguages.has(language) && !dismissed.includes(language)
  );
  if (claimed.length === 0) {
    return;
  }
  for (const language of claimed) {
    offeredLanguages.add(language);
  }
  try {
    await offer(context, client, claimed);
  } finally {
    for (const language of claimed) {
      offeredLanguages.delete(language);
    }
  }
}

async function offer(
  context: vscode.ExtensionContext,
  client: StandaloneLanguagesClient,
  claimed: readonly string[]
): Promise<void> {
  const catalog = await readCatalog(client);
  const candidates = catalog.filter(entry => claimed.includes(entry.language));
  if (candidates.length === 0) {
    return;
  }
  const enabled = await readEnabledLanguages(client, catalog);
  if (enabled === undefined) {
    return;
  }
  const suggested = candidates.filter(entry => !enabled.includes(entry.language));
  if (suggested.length === 0) {
    return;
  }
  const languages = suggested.map(entry => entry.language);
  const choice = await vscode.window.showInformationMessage(
    languageEnablementMessage(suggested.map(entry => entry.name)),
    ENABLE_ACTION,
    MANAGE_LANGUAGES_ACTION,
    DONT_ASK_AGAIN_ACTION
  );
  switch (choice) {
    case ENABLE_ACTION:
      await enable(context, languages, enabled);
      break;
    case MANAGE_LANGUAGES_ACTION:
      await vscode.commands.executeCommand(Commands.FOCUS_STANDALONE_MODE_VIEW);
      break;
    case DONT_ASK_AGAIN_ACTION:
      await rememberDismissed(context, languages);
      break;
    default:
      // The notification was closed without an answer: ask again next time
      break;
  }
}

/**
 * Only the setting is saved: the configuration listener tells the language server and refreshes the view.
 * The selection saved now is the base, as the user may have changed it since the prompt was shown.
 */
async function enable(
  context: vscode.ExtensionContext,
  languages: readonly string[],
  enabledWhenOffered: readonly string[]
) {
  await serialized(async () => {
    try {
      const base = getStandaloneEnabledLanguages() ?? enabledWhenOffered;
      await saveStandaloneEnabledLanguages(union(base, languages));
    } catch (error) {
      logToSonarLintOutput(`Could not enable suggested languages: ${String(error)}`);
      return;
    }
    await dismiss(context, languages);
  });
}

async function rememberDismissed(context: vscode.ExtensionContext, languages: readonly string[]): Promise<void> {
  await serialized(() => dismiss(context, languages));
}

/**
 * Union the languages into the dismissal stored now. A prompt that was already open must not
 * overwrite a dismissal saved by another prompt from the snapshot it took before being shown.
 */
async function dismiss(context: vscode.ExtensionContext, languages: readonly string[]): Promise<void> {
  await context.globalState.update(DISMISSED_LANGUAGE_SUGGESTIONS_KEY, union(readDismissed(context), languages));
}

function serialized(write: () => Promise<void>): Promise<void> {
  const next = persistence.then(write);
  persistence = next.catch(() => undefined);
  return next;
}

async function readCatalog(client: StandaloneLanguagesClient): Promise<ExtendedServer.StandaloneLanguage[]> {
  try {
    return (await client.listStandaloneLanguages())?.languages ?? [];
  } catch (error) {
    logToSonarLintOutput(`Could not read the standalone languages to suggest: ${String(error)}`);
    return [];
  }
}

/**
 * The saved selection is the source of truth. Only without one, the statuses tell the default languages.
 * @returns `undefined` when the selection is unknown: reporting it as empty would make "Enable" overwrite it.
 */
async function readEnabledLanguages(
  client: StandaloneLanguagesClient,
  catalog: ExtendedServer.StandaloneLanguage[]
): Promise<string[] | undefined> {
  const selection = getStandaloneEnabledLanguages();
  try {
    const statuses = selection ? [] : ((await client.getPluginStatuses(null))?.pluginStatuses ?? []);
    return StandaloneLanguageList.load({ catalog, statuses, selection }).enabledLanguages();
  } catch (error) {
    logToSonarLintOutput(`Could not read the standalone language selection: ${String(error)}`);
    return undefined;
  }
}

function readDismissed(context: vscode.ExtensionContext): string[] {
  const stored = context.globalState.get<string[]>(DISMISSED_LANGUAGE_SUGGESTIONS_KEY, []);
  return Array.isArray(stored) ? stored.filter(language => typeof language === 'string') : [];
}

/** Same wording as IntelliJ: one language uses "this language", several use "these languages". */
function languageEnablementMessage(languageNames: readonly string[]): string {
  const names = [...languageNames].sort(compareLabels);
  const detected =
    names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
  const languageWord = names.length > 1 ? 'these languages' : 'this language';
  return `We detected the usage of ${detected}. Would you like to enable ${languageWord} for analysis?`;
}

/** Persisted identifiers are sorted the same way whatever the locale of the user. */
function union(current: readonly string[], added: readonly string[]): string[] {
  return [...new Set([...current, ...added].filter(Boolean))].sort((a, b) => a.localeCompare(b, 'en'));
}
