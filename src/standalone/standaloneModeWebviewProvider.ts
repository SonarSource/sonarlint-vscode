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
import { getStandaloneEnabledLanguages } from '../settings/standaloneLanguages';
import { logToSonarLintOutput } from '../util/logging';
import { resolveExtensionFile } from '../util/util';
import { ResourceResolver } from '../util/webview';
import { STANDALONE_DISCLAIMER, StandaloneLanguageList, StandaloneRow } from './standaloneMode';
import {
  loadStandaloneLanguages,
  saveStandaloneLanguages,
  StandaloneLanguagesClient
} from './standaloneLanguagesService';

const WEBVIEW_UI_DIR = 'webview-ui';
const STYLES_DIR = 'styles';

/** What the view needs from the language client: loading the languages and retrying a download. */
export type StandaloneViewClient = StandaloneLanguagesClient &
  Pick<SonarLintExtendedLanguageClient, 'retryLanguageDownload'>;

type WebviewMessage = { command: 'ready' } | { command: 'toggle' | 'retry'; language: string };

function parseMessage(message: unknown): WebviewMessage | undefined {
  if (typeof message !== 'object' || message === null) {
    return undefined;
  }
  const { command, language } = message as { command?: unknown; language?: unknown };
  if (command === 'ready') {
    return { command };
  }
  if ((command === 'toggle' || command === 'retry') && typeof language === 'string' && language.length > 0) {
    return { command, language };
  }
  return undefined;
}

export class StandaloneModeWebviewProvider implements vscode.WebviewViewProvider {
  private view?: vscode.WebviewView;
  /** `undefined` until the languages are loaded for the current view. */
  private languages?: StandaloneLanguageList;
  private loadGeneration = 0;
  /** Serializes the toggles, so that their saves cannot finish out of order. */
  private toggles: Promise<void> = Promise.resolve();

  constructor(
    private readonly extensionContext: vscode.ExtensionContext,
    private readonly languageClient: StandaloneViewClient
  ) {}

  resolveWebviewView(
    webviewView: vscode.WebviewView,
    _context: vscode.WebviewViewResolveContext,
    _token: vscode.CancellationToken
  ): void {
    this.view = webviewView;
    webviewView.onDidDispose(
      () => {
        if (this.view === webviewView) {
          this.view = undefined;
          this.languages = undefined;
          // A load still in flight belongs to the disposed view
          this.loadGeneration++;
        }
      },
      undefined,
      this.extensionContext.subscriptions
    );
    webviewView.webview.options = {
      enableScripts: true,
      localResourceRoots: [
        vscode.Uri.joinPath(this.extensionContext.extensionUri, WEBVIEW_UI_DIR),
        vscode.Uri.joinPath(this.extensionContext.extensionUri, STYLES_DIR)
      ]
    };
    webviewView.webview.onDidReceiveMessage(
      message =>
        this.handleMessage(message).catch(error =>
          logToSonarLintOutput(`Could not handle standalone mode action: ${String(error)}`)
        ),
      undefined,
      this.extensionContext.subscriptions
    );
    webviewView.webview.html = this.html(webviewView.webview);
  }

  /** Applies the plugin statuses pushed by the language server. */
  applyStatuses(configScopeId: string | null, pluginStatuses: ExtendedServer.PluginStatusDto[]): void {
    if (configScopeId || !this.languages) {
      // The statuses of a bound folder are not the standalone ones, and the list is not loaded yet
      return;
    }
    this.languages = this.languages.withStatuses(pluginStatuses);
    this.postRows(this.languages.rows());
  }

  /** Re-reads the saved selection: the setting changed, whoever changed it. */
  refreshSelection(): void {
    if (!this.languages) {
      return;
    }
    this.languages = this.languages.withSelection(getStandaloneEnabledLanguages());
    this.postRows(this.languages.rows());
  }

  private async handleMessage(raw: unknown): Promise<void> {
    const message = parseMessage(raw);
    switch (message?.command) {
      case 'ready':
        await this.reload();
        break;
      case 'toggle': {
        const { language } = message;
        this.toggles = this.toggles.then(() => this.toggle(language));
        await this.toggles;
        break;
      }
      case 'retry':
        await this.retry(message.language);
        break;
      case undefined:
        break;
      default: {
        const unexpected: never = message;
        throw new Error(`Unexpected message: ${JSON.stringify(unexpected)}`);
      }
    }
  }

  private async reload(): Promise<void> {
    this.loadGeneration += 1;
    const generation = this.loadGeneration;
    const view = this.view;
    try {
      const languages = await loadStandaloneLanguages(this.languageClient);
      if (this.isStale(view, generation)) {
        return;
      }
      this.languages = languages;
      this.postRows(languages.rows());
    } catch (error) {
      logToSonarLintOutput(`Could not load standalone languages: ${String(error)}`);
      if (!this.isStale(view, generation)) {
        this.postMessage({ command: 'error' });
      }
    }
  }

  private isStale(view: vscode.WebviewView | undefined, generation: number): boolean {
    return this.view !== view || this.loadGeneration !== generation;
  }

  /** Never rejects: a rejection would break the chain of the toggles. */
  private async toggle(language: string): Promise<void> {
    const toggled = this.languages?.toggle(language);
    if (!toggled) {
      return;
    }
    this.languages = toggled;
    this.postRows(toggled.rows());
    try {
      await saveStandaloneLanguages(toggled);
    } catch (error) {
      logToSonarLintOutput(`Could not update enabled languages: ${String(error)}`);
      // Roll back to what is saved
      this.refreshSelection();
    }
  }

  /** Asks for the download again, only for a language that can be retried and once until the next statuses. */
  private async retry(language: string): Promise<void> {
    const previous = this.languages;
    const requested = previous?.retry(language);
    if (!previous || !requested) {
      return;
    }
    this.languages = requested;
    this.postRows(requested.rows());
    try {
      await this.languageClient.retryLanguageDownload(language);
    } catch (error) {
      logToSonarLintOutput(`Could not retry the download of ${language}: ${String(error)}`);
      // Give the Retry button back, unless newer statuses have replaced the list meanwhile
      if (this.languages === requested) {
        this.languages = previous;
        this.postRows(previous.rows());
      }
    }
  }

  private postRows(rows: StandaloneRow[]): void {
    this.postMessage({ command: 'show', rows });
  }

  private postMessage(message: { command: 'show'; rows: StandaloneRow[] } | { command: 'error' }): void {
    void this.view?.webview.postMessage(message);
  }

  private html(webview: vscode.Webview): string {
    const resolver = new ResourceResolver(this.extensionContext, webview);
    const template = fs.readFileSync(resolveExtensionFile(WEBVIEW_UI_DIR, 'standaloneMode.html').fsPath, 'utf8');
    return template
      .replaceAll('{{cspSource}}', webview.cspSource)
      .replace('{{disclaimer}}', STANDALONE_DISCLAIMER)
      .replace('{{styleSrc}}', resolver.resolve(STYLES_DIR, 'standaloneMode.css'))
      .replace('{{scriptSrc}}', resolver.resolve(WEBVIEW_UI_DIR, 'standaloneMode.js'));
  }
}
