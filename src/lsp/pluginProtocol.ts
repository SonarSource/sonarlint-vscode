/* --------------------------------------------------------------------------------------------
 * SonarLint for VisualStudio Code
 * Copyright (C) SonarSource Sàrl
 * sonarlint@sonarsource.com
 * Licensed under the LGPLv3 License. See LICENSE.txt in the project root for license information.
 * ------------------------------------------------------------------------------------------ */
'use strict';

import * as lsp from 'vscode-languageserver-protocol';

export type PluginStateDto = 'ACTIVE' | 'SYNCED' | 'DOWNLOADING' | 'FAILED' | 'PREMIUM' | 'UNSUPPORTED' | 'DISABLED';

export type ArtifactSourceDto = 'EMBEDDED' | 'ON_DEMAND' | 'SONARQUBE_SERVER' | 'SONARQUBE_CLOUD';

export interface PluginStatusDto {
  language: string;
  pluginName: string;
  state: PluginStateDto;
  source: ArtifactSourceDto;
  actualVersion?: string;
  overriddenVersion?: string;
  /** Version of the SonarQube Server that provided this plugin (e.g. "2025.1"). Only set when source is SONARQUBE_SERVER. */
  serverVersion?: string;
}

export interface GetPluginStatusesParams {
  configurationScopeId: string | null;
}

export interface GetPluginStatusesResponse {
  pluginStatuses: PluginStatusDto[];
}

export namespace GetPluginStatuses {
  export const type = new lsp.RequestType<GetPluginStatusesParams, GetPluginStatusesResponse, void>(
    'sonarlint/getPluginStatuses'
  );
}

export namespace SupportedLanguagesPanelOpened {
  export const type = new lsp.NotificationType0('sonarlint/supportedLanguagesPanelOpened');
}

export namespace SupportedLanguagesPanelCtaClicked {
  export const type = new lsp.NotificationType0('sonarlint/supportedLanguagesPanelCtaClicked');
}

export interface SetStandaloneEnabledLanguagesParams {
  /** `null` means the user never chose: the language server applies its default languages. */
  standaloneEnabledLanguages: string[] | null;
}

export namespace SetStandaloneEnabledLanguages {
  export const type = new lsp.NotificationType<SetStandaloneEnabledLanguagesParams>(
    'sonarlint/setStandaloneEnabledLanguages'
  );
}

export interface StandaloneLanguage {
  /** Enum name of the language: the identifier persisted in the settings and sent back to the language server. */
  language: string;
  /** Label to display. */
  name: string;
}

export interface ListStandaloneLanguagesResponse {
  languages: StandaloneLanguage[];
}

export namespace ListStandaloneLanguages {
  export const type = new lsp.RequestType0<ListStandaloneLanguagesResponse, void>('sonarlint/listStandaloneLanguages');
}

export interface SuggestEnablingLanguagesParams {
  configurationScopeId: string;
  /** Enum names of the languages detected in the project, as in the standalone catalog. */
  languages: string[];
  /** Enum name of what triggered the suggestion. */
  trigger: string;
}

export namespace SuggestEnablingLanguages {
  export const type = new lsp.NotificationType<SuggestEnablingLanguagesParams>('sonarlint/suggestEnablingLanguages');
}

export interface RetryLanguageDownloadParams {
  /** Enum name of the language, e.g. `'CPP'`: the same string as {@link StandaloneLanguage.language}. */
  language: string;
}

export namespace RetryLanguageDownload {
  export const type = new lsp.NotificationType<RetryLanguageDownloadParams>('sonarlint/retryLanguageDownload');
}
