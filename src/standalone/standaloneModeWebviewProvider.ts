/* --------------------------------------------------------------------------------------------
 * SonarLint for VisualStudio Code
 * Copyright (C) SonarSource Sàrl
 * sonarlint@sonarsource.com
 * Licensed under the LGPLv3 License. See LICENSE.txt in the project root for license information.
 * ------------------------------------------------------------------------------------------ */
'use strict';

import * as fs from 'node:fs';
import * as vscode from 'vscode';
import { SonarLintExtendedLanguageClient } from '../lsp/client';
import { ExtendedServer } from '../lsp/protocol';
import {
  ARTIFACT_SOURCE_BY_ORDINAL,
  PLUGIN_STATE_BY_ORDINAL,
  resolveEnumValue
} from '../plugin/pluginStatusPanel';
import { getStandaloneEnabledLanguages, saveStandaloneEnabledLanguages } from '../settings/standaloneLanguages';
import { logToSonarLintOutput } from '../util/logging';
import { resolveExtensionFile } from '../util/util';
import { ResourceResolver } from '../util/webview';
import { RawStandaloneStatus, StandaloneLanguageList, StandaloneRow } from './standaloneMode';

const WEBVIEW_UI_DIR = 'webview-ui';

export class StandaloneModeWebviewProvider implements vscode.WebviewViewProvider {
  private view?: vscode.WebviewView;
  private readonly languages = new StandaloneLanguageList();

  constructor(
    private readonly extensionContext: vscode.ExtensionContext,
    private readonly languageClient: SonarLintExtendedLanguageClient
  ) {}

  resolveWebviewView(
    webviewView: vscode.WebviewView,
    _context: vscode.WebviewViewResolveContext,
    _token: vscode.CancellationToken
  ): void {
    this.view = webviewView;
    webviewView.onDidDispose(() => {
      if (this.view === webviewView) {
        this.view = undefined;
        this.languages.resetOrder();
      }
    });
    webviewView.webview.options = {
      enableScripts: true,
      localResourceRoots: [this.extensionContext.extensionUri]
    };
    webviewView.webview.onDidReceiveMessage(message => {
      void this.handleMessage(message).catch(error =>
        logToSonarLintOutput(`Could not handle standalone mode action: ${String(error)}`)
      );
    });
    webviewView.webview.html = this.html(webviewView.webview);
  }

  applyStatuses(configScopeId: string | null, pluginStatuses: ExtendedServer.PluginStatusDto[]): void {
    const rows = this.languages.applyStatuses(configScopeId, pluginStatuses.map(toStandaloneStatus));
    if (rows) {
      this.postRows(rows);
    }
  }

  hasLoadedCatalog(): boolean {
    return this.languages.hasCatalog();
  }

  currentEnabledLanguages(): string[] {
    return this.languages.currentEnabled();
  }

  /**
   * Adopts the selection that was just saved, so the view does not keep a stale one.
   */
  rememberEnabled(enabledLanguages: readonly string[]): void {
    if (!this.languages.hasCatalog()) {
      return;
    }
    this.languages.setSelection(enabledLanguages);
    this.postRows(this.languages.rows());
  }

  private async handleMessage(message: { command?: string; language?: string }): Promise<void> {
    switch (message.command) {
      case 'ready':
        await this.reload();
        break;
      case 'toggle':
        if (message.language) {
          await this.toggle(message.language);
        }
        break;
      case 'retry':
        if (message.language) {
          await this.languageClient.retryLanguageDownload(message.language);
        }
        break;
      default:
        break;
    }
  }

  private async reload(): Promise<void> {
    try {
      this.postRows(await loadStandaloneLanguages(this.languageClient, this.languages));
    } catch (error) {
      logToSonarLintOutput(`Could not load standalone languages: ${String(error)}`);
      this.postRows(this.languages.rows());
    }
  }

  private async toggle(language: string): Promise<void> {
    const toggled = this.languages.toggle(language);
    if (!toggled) {
      return;
    }
    this.postRows(toggled.rows);
    try {
      await updateStandaloneEnabledLanguages(this.languageClient, toggled.enabledLanguages);
    } catch (error) {
      logToSonarLintOutput(`Could not update enabled languages: ${String(error)}`);
      await this.reload();
    }
  }

  private postRows(rows: ReturnType<StandaloneLanguageList['rows']>): void {
    void this.view?.webview.postMessage({ command: 'show', rows });
  }

  private html(webview: vscode.Webview): string {
    const resolver = new ResourceResolver(this.extensionContext, webview);
    const template = fs.readFileSync(resolveExtensionFile(WEBVIEW_UI_DIR, 'standaloneMode.html').fsPath, 'utf8');
    return template
      .replaceAll('{{cspSource}}', webview.cspSource)
      .replace('{{styleSrc}}', resolver.resolve('styles', 'standaloneMode.css'))
      .replace('{{scriptSrc}}', resolver.resolve(WEBVIEW_UI_DIR, 'standaloneMode.js'));
  }
}

/**
 * Saves the selection in the user settings, then sends it to the language server.
 */
export async function updateStandaloneEnabledLanguages(
  client: Pick<SonarLintExtendedLanguageClient, 'setStandaloneEnabledLanguages'>,
  enabledLanguages: readonly string[]
): Promise<void> {
  await saveStandaloneEnabledLanguages(enabledLanguages);
  await client.setStandaloneEnabledLanguages([...enabledLanguages]);
}

/**
 * Loads the standalone catalog, the statuses and the saved selection into `languages`.
 * @returns the rows to display
 */
export async function loadStandaloneLanguages(
  client: Pick<SonarLintExtendedLanguageClient, 'listStandaloneLanguages' | 'getPluginStatuses'>,
  languages: StandaloneLanguageList
): Promise<StandaloneRow[]> {
  const [catalog, statuses] = await Promise.all([client.listStandaloneLanguages(), client.getPluginStatuses(null)]);
  languages.setCatalog(catalog?.languages ?? []);
  languages.setSelection(getStandaloneEnabledLanguages());
  return languages.applyStatuses(null, (statuses?.pluginStatuses ?? []).map(toStandaloneStatus)) ?? [];
}

export function toStandaloneStatus(status: ExtendedServer.PluginStatusDto): RawStandaloneStatus {
  return {
    language: status.language,
    name: status.pluginName,
    state: resolveEnumValue(status.state, PLUGIN_STATE_BY_ORDINAL),
    source: resolveEnumValue(status.source, ARTIFACT_SOURCE_BY_ORDINAL)
  };
}
