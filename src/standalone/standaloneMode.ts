/* --------------------------------------------------------------------------------------------
 * SonarLint for VisualStudio Code
 * Copyright (C) SonarSource Sàrl
 * sonarlint@sonarsource.com
 * Licensed under the LGPLv3 License. See LICENSE.txt in the project root for license information.
 * ------------------------------------------------------------------------------------------ */
'use strict';

import { ExtendedServer } from '../lsp/protocol';

export const CONNECTED_ONLY_STATUS = 'Only with Cloud or Server';

export const STANDALONE_DISCLAIMER =
  'These settings apply only in standalone mode, when not connected to SonarQube Server or Cloud.';

export type StatusKind = 'active' | 'failed' | 'warning' | 'disabled' | 'muted';

export interface StandaloneRow {
  language: string;
  name: string;
  connectedOnly: boolean;
  statusLabel: string;
  statusKind: StatusKind;
  canRetry: boolean;
  actionLabel: 'Enable' | 'Disable' | null;
}

/** The states of a language that is shown: unsupported languages and premium languages of the catalog are hidden. */
type DisplayedState = Exclude<ExtendedServer.PluginStateDto, 'UNSUPPORTED' | 'PREMIUM'>;

/** A plugin status, classified once against the standalone catalog. */
type ClassifiedStatus =
  | {
      kind: 'standalone';
      language: string;
      name: string;
      state: DisplayedState;
      source: ExtendedServer.ArtifactSourceDto;
    }
  | { kind: 'connectedOnly'; language: string; name: string };

export interface StandaloneSnapshot {
  /** The languages that can be analyzed in standalone mode. */
  catalog: readonly ExtendedServer.StandaloneLanguage[];
  /** The plugin statuses of the folder-less scope. */
  statuses: readonly ExtendedServer.PluginStatusDto[];
  /** The languages the user chose, or `null` when the user never chose. */
  selection: readonly string[] | null;
}

const STATE_PRESENTATION: Record<DisplayedState, { label: string; kind: StatusKind }> = {
  ACTIVE: { label: 'Active', kind: 'active' },
  FAILED: { label: 'Failed', kind: 'failed' },
  SYNCED: { label: 'Synced', kind: 'warning' },
  DISABLED: { label: 'Disabled', kind: 'disabled' },
  DOWNLOADING: { label: 'Installing...', kind: 'warning' }
};

function classify(
  status: ExtendedServer.PluginStatusDto,
  catalog: ReadonlyMap<string, string>
): ClassifiedStatus | undefined {
  const catalogName = catalog.get(status.language);
  // The name of the status wins over the one of the catalog, which only fills the gaps
  const name = status.pluginName?.trim() || catalogName || status.language;
  const { state } = status;
  switch (state) {
    case 'UNSUPPORTED':
      return undefined;
    case 'PREMIUM':
      return catalogName === undefined ? { kind: 'connectedOnly', language: status.language, name } : undefined;
    case 'ACTIVE':
    case 'FAILED':
    case 'SYNCED':
    case 'DISABLED':
    case 'DOWNLOADING':
      return catalogName === undefined
        ? { kind: 'connectedOnly', language: status.language, name }
        : { kind: 'standalone', language: status.language, name, state, source: status.source };
    default: {
      const unexpected: never = state;
      throw new Error(`Unexpected plugin state: ${String(unexpected)}`);
    }
  }
}

function toRow(status: ClassifiedStatus, enabledLanguages: ReadonlySet<string>): StandaloneRow {
  if (status.kind === 'connectedOnly') {
    return {
      language: status.language,
      name: status.name,
      connectedOnly: true,
      statusLabel: CONNECTED_ONLY_STATUS,
      statusKind: 'muted',
      canRetry: false,
      actionLabel: null
    };
  }
  const enabled = enabledLanguages.has(status.language);
  // A language the user turned off shows as disabled whatever its plugin state is
  const presentation = STATE_PRESENTATION[enabled ? status.state : 'DISABLED'];
  return {
    language: status.language,
    name: status.name,
    connectedOnly: false,
    statusLabel: presentation.label,
    statusKind: presentation.kind,
    canRetry: enabled && status.state === 'FAILED' && status.source === 'ON_DEMAND',
    actionLabel: enabled ? 'Disable' : 'Enable'
  };
}

function compareRows(selectedAtBuild: ReadonlySet<string>) {
  return (left: StandaloneRow, right: StandaloneRow) => {
    if (left.connectedOnly !== right.connectedOnly) {
      return left.connectedOnly ? 1 : -1;
    }
    const leftSelected = selectedAtBuild.has(left.language);
    const rightSelected = selectedAtBuild.has(right.language);
    if (leftSelected !== rightSelected) {
      return leftSelected ? -1 : 1;
    }
    return compareLabels(left.name, right.name);
  };
}

export function compareLabels(left: string, right: string): number {
  return left.localeCompare(right, undefined, { sensitivity: 'base' });
}

/**
 * Immutable state of the standalone languages: the catalog, the statuses and the selection are known together.
 * A language is enabled according to the user's selection when there is one, and according to the statuses
 * (the language server's defaults) otherwise.
 *
 * The rows are ordered by what was enabled when the list was loaded, so a toggle or a later update does not
 * move a row. Load a new list to take a new order.
 *
 * Updates ({@link withStatuses}, {@link withSelection}, {@link toggle}) return a new list and keep that order.
 */
export class StandaloneLanguageList {
  private constructor(
    private readonly catalog: ReadonlyMap<string, string>,
    private readonly statuses: readonly ClassifiedStatus[],
    private readonly selection: ReadonlySet<string> | undefined,
    private readonly selectedAtBuild: ReadonlySet<string>,
    private readonly pendingRetries: ReadonlySet<string> = new Set()
  ) {}

  static load({ catalog, statuses, selection }: StandaloneSnapshot): StandaloneLanguageList {
    const names = new Map(catalog.map(entry => [entry.language, entry.name]));
    const classified = StandaloneLanguageList.classifyAll(statuses, names);
    const chosen = selection ? new Set(selection) : undefined;
    return new StandaloneLanguageList(names, classified, chosen, enabledIn(names, classified, chosen));
  }

  private static classifyAll(
    statuses: readonly ExtendedServer.PluginStatusDto[],
    catalog: ReadonlyMap<string, string>
  ): ClassifiedStatus[] {
    return statuses.map(status => classify(status, catalog)).filter(status => status !== undefined);
  }

  /** The rows to display. */
  rows(): StandaloneRow[] {
    const enabled = this.enabledSet();
    return this.statuses
      .map(status => toRow(status, enabled))
      .map(row => (this.pendingRetries.has(row.language) ? { ...row, canRetry: false } : row))
      .sort(compareRows(this.selectedAtBuild));
  }

  /** The enabled languages, sorted, as persisted in the settings. */
  enabledLanguages(): string[] {
    return [...this.enabledSet()].sort(compareLabels);
  }

  /**
   * The list after a new status push for the folder-less scope.
   * The retries requested so far are forgotten: the statuses tell where the downloads stand.
   */
  withStatuses(statuses: readonly ExtendedServer.PluginStatusDto[]): StandaloneLanguageList {
    return new StandaloneLanguageList(
      this.catalog,
      StandaloneLanguageList.classifyAll(statuses, this.catalog),
      this.selection,
      this.selectedAtBuild
    );
  }

  /** The list after the saved selection changed: `null` when the user never chose. */
  withSelection(selection: readonly string[] | null): StandaloneLanguageList {
    return new StandaloneLanguageList(
      this.catalog,
      this.statuses,
      selection ? new Set(selection) : undefined,
      this.selectedAtBuild,
      this.pendingRetries
    );
  }

  /**
   * @returns the list with the language flipped, whose `enabledLanguages()` is the selection to save,
   *          or `undefined` when the language is not a standalone language that is shown.
   */
  toggle(language: string): StandaloneLanguageList | undefined {
    if (!this.statuses.some(status => status.kind === 'standalone' && status.language === language)) {
      return undefined;
    }
    const next = this.enabledSet();
    if (!next.delete(language)) {
      next.add(language);
    }
    return new StandaloneLanguageList(this.catalog, this.statuses, next, this.selectedAtBuild, this.pendingRetries);
  }

  /**
   * @returns the list where the retry of the download is requested, or `undefined` when the language cannot be
   *          retried: connected-only, disabled, not failed, or already requested since the last statuses.
   */
  retry(language: string): StandaloneLanguageList | undefined {
    if (!this.rows().some(row => row.language === language && row.canRetry)) {
      return undefined;
    }
    return new StandaloneLanguageList(
      this.catalog,
      this.statuses,
      this.selection,
      this.selectedAtBuild,
      new Set(this.pendingRetries).add(language)
    );
  }

  private enabledSet(): Set<string> {
    return enabledIn(this.catalog, this.statuses, this.selection);
  }
}

/** The selection restricted to the catalog, or the languages that are not disabled by the statuses. */
function enabledIn(
  catalog: ReadonlyMap<string, string>,
  statuses: readonly ClassifiedStatus[],
  selection: ReadonlySet<string> | undefined
): Set<string> {
  if (selection) {
    return new Set([...selection].filter(language => catalog.has(language)));
  }
  return new Set(
    statuses
      .filter(status => status.kind === 'standalone' && status.state !== 'DISABLED')
      .map(status => status.language)
  );
}
