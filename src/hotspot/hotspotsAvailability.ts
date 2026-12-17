/* --------------------------------------------------------------------------------------------
 * SonarLint for VisualStudio Code
 * Copyright (C) SonarSource Sàrl
 * sonarlint@sonarsource.com
 * Licensed under the LGPLv3 License. See LICENSE.txt in the project root for license information.
 * ------------------------------------------------------------------------------------------ */
'use strict';

import * as vscode from 'vscode';
import { ExtendedClient } from '../lsp/protocol';
import { logToSonarLintOutput } from '../util/logging';
import { code2ProtocolConverter } from '../util/uri';

export const HOTSPOTS_AVAILABLE_CONTEXT_KEY = 'sonarqube.hotspotsAvailable';

/**
 * Tracks, per configuration scope, whether the language server reported Security Hotspots as available.
 * The Hotspots UI is shown when any workspace folder has not been reported unavailable, or when any scope,
 * such as a sub-project inside a folder, has been reported available.
 */
export class HotspotsAvailability {
  private static _instance: HotspotsAvailability;
  private readonly availabilityPerScope = new Map<string, boolean>();

  constructor(private readonly workspaceFolders: () => readonly vscode.WorkspaceFolder[]) {}

  static get instance(): HotspotsAvailability {
    if (!HotspotsAvailability._instance) {
      HotspotsAvailability._instance = new HotspotsAvailability(() => vscode.workspace.workspaceFolders ?? []);
    }
    return HotspotsAvailability._instance;
  }

  static init(context: vscode.ExtensionContext) {
    const availability = HotspotsAvailability.instance;
    context.subscriptions.push(
      vscode.workspace.onDidChangeWorkspaceFolders(event =>
        void availability.onDidChangeWorkspaceFolders(event).catch(logHotspotsAvailabilityError)
      )
    );
    void availability.updateContext().catch(logHotspotsAvailabilityError);
  }

  async update(params: ExtendedClient.DidChangeHotspotsAvailabilityParams) {
    this.availabilityPerScope.set(params.configurationScopeId, params.available);
    await this.updateContext();
  }

  async onDidChangeWorkspaceFolders(event: vscode.WorkspaceFoldersChangeEvent) {
    for (const folder of event.removed) {
      const folderScopeId = code2ProtocolConverter(folder.uri);
      for (const scopeId of [...this.availabilityPerScope.keys()]) {
        if (scopeId === folderScopeId || scopeId.startsWith(`${folderScopeId}/`)) {
          this.availabilityPerScope.delete(scopeId);
        }
      }
    }
    await this.updateContext();
  }

  isAvailable(): boolean {
    const someFolderNotReportedUnavailable = this.workspaceFolders().some(
      folder => this.availabilityPerScope.get(code2ProtocolConverter(folder.uri)) !== false
    );
    return someFolderNotReportedUnavailable || [...this.availabilityPerScope.values()].includes(true);
  }

  async updateContext() {
    await vscode.commands.executeCommand('setContext', HOTSPOTS_AVAILABLE_CONTEXT_KEY, this.isAvailable());
  }
}

export function logHotspotsAvailabilityError(error: unknown) {
  logToSonarLintOutput(`Could not update the hotspots availability: ${error instanceof Error ? error.message : JSON.stringify(error)}`);
}
