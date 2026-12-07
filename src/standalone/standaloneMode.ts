/* --------------------------------------------------------------------------------------------
 * SonarLint for VisualStudio Code
 * Copyright (C) SonarSource Sàrl
 * sonarlint@sonarsource.com
 * Licensed under the LGPLv3 License. See LICENSE.txt in the project root for license information.
 * ------------------------------------------------------------------------------------------ */
'use strict';

export const CONNECTED_ONLY_STATUS = 'Only with Cloud or Server';

export const STANDALONE_DISCLAIMER =
  'These settings apply only in standalone mode, when not connected to SonarQube Server or Cloud.';

export type StatusKind = 'active' | 'failed' | 'warning' | 'disabled' | 'muted';

export interface StandaloneLanguageStatus {
  language?: string;
  name?: string;
  state: string;
  source: string;
}

/**
 * A language of the standalone catalog.
 * `language` is the enum value of the language server, opaque to the extension: it is only compared with the
 * `language` of the statuses. `key` identifies the language everywhere else, and in the saved selection.
 */
export interface StandaloneLanguageEntry {
  language: unknown;
  key: string;
  name: string;
}

/** A plugin status, as received from the language server. */
export interface RawStandaloneStatus {
  language?: unknown;
  name?: string;
  state: string;
  source: string;
}

export interface StandaloneRow {
  language: string;
  name: string;
  connectedOnly: boolean;
  enabled: boolean;
  statusLabel: string;
  statusKind: StatusKind;
  canRetry: boolean;
  actionLabel: 'Enable' | 'Disable' | null;
}

export function languagesEnabledByStatuses(
  statuses: StandaloneLanguageStatus[],
  standaloneLanguages: ReadonlySet<string>
): Set<string> {
  const enabled = new Set<string>();
  for (const status of statuses) {
    if (!status.language || !standaloneLanguages.has(status.language)) {
      continue;
    }
    if (status.state === 'DISABLED' || status.state === 'UNSUPPORTED' || status.state === 'PREMIUM') {
      continue;
    }
    enabled.add(status.language);
  }
  return enabled;
}

export function buildStandaloneRows(
  statuses: StandaloneLanguageStatus[],
  standaloneLanguages: ReadonlySet<string>,
  enabledLanguages: ReadonlySet<string>,
  selectedAtBuild: ReadonlySet<string>
): StandaloneRow[] {
  const rows = statuses
    .map(status => toRow(status, standaloneLanguages, enabledLanguages))
    .filter((row): row is StandaloneRow => row !== undefined);
  rows.sort(compareRows(selectedAtBuild));
  return rows;
}

function toRow(
  status: StandaloneLanguageStatus,
  standaloneLanguages: ReadonlySet<string>,
  enabledLanguages: ReadonlySet<string>
): StandaloneRow | undefined {
  if (!status.language || status.state === 'UNSUPPORTED') {
    return undefined;
  }
  const connectedOnly = !standaloneLanguages.has(status.language);
  if (!connectedOnly && status.state === 'PREMIUM') {
    return undefined;
  }
  const name = status.name?.trim() || status.language;
  if (connectedOnly) {
    return {
      language: status.language,
      name,
      connectedOnly: true,
      enabled: false,
      statusLabel: CONNECTED_ONLY_STATUS,
      statusKind: 'muted',
      canRetry: false,
      actionLabel: null
    };
  }
  if (!enabledLanguages.has(status.language)) {
    return {
      language: status.language,
      name,
      connectedOnly: false,
      enabled: false,
      statusLabel: 'Disabled',
      statusKind: 'disabled',
      canRetry: false,
      actionLabel: 'Enable'
    };
  }
  return {
    language: status.language,
    name,
    connectedOnly: false,
    enabled: true,
    statusLabel: labelFor(status.state),
    statusKind: kindFor(status.state),
    canRetry: status.state === 'FAILED' && status.source === 'ON_DEMAND',
    actionLabel: 'Disable'
  };
}

function labelFor(state: string): string {
  switch (state) {
    case 'ACTIVE':
      return 'Active';
    case 'FAILED':
      return 'Failed';
    case 'SYNCED':
      return 'Synced';
    case 'DISABLED':
      return 'Disabled';
    case 'DOWNLOADING':
      return 'Installing...';
    default:
      return state;
  }
}

function kindFor(state: string): StatusKind {
  switch (state) {
    case 'ACTIVE':
      return 'active';
    case 'FAILED':
      return 'failed';
    case 'DISABLED':
      return 'disabled';
    default:
      return 'warning';
  }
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
 * Drawer state for standalone languages. A language is enabled according to the user's selection
 * when there is one, and according to the statuses (the language server's defaults) otherwise.
 * The order is captured the first time statuses arrive
 * with a known catalog, or at the first toggle when the catalog arrived after the statuses, so a
 * toggle does not move the row.
 */
export class StandaloneLanguageList {
  private standaloneLanguages = new Set<string>();
  private catalog = new Map<unknown, StandaloneLanguageEntry>();
  private selection?: Set<string>;
  private selectedAtBuild?: Set<string>;
  private statuses: RawStandaloneStatus[] = [];

  setCatalog(languages: readonly StandaloneLanguageEntry[]): void {
    this.catalog = new Map(languages.map(entry => [entry.language, entry]));
    this.standaloneLanguages = new Set(languages.map(entry => entry.key));
  }

  /**
   * @param languages the languages the user chose, or `null` when the user never chose
   */
  setSelection(languages: readonly string[] | null): void {
    this.selection = languages ? new Set(languages) : undefined;
  }

  /**
   * @returns the rows to display, or `undefined` when a bound-scope snapshot must be ignored.
   *         An empty list when the standalone catalog is not known yet.
   */
  applyStatuses(
    configScopeId: string | null | undefined,
    statuses: RawStandaloneStatus[]
  ): StandaloneRow[] | undefined {
    if (configScopeId) {
      return undefined;
    }
    this.statuses = statuses;
    if (this.standaloneLanguages.size === 0) {
      return [];
    }
    this.rememberOrder();
    return this.rows();
  }

  /**
   * @returns the updated rows and the selection to persist, or `undefined` when the language
   *          cannot be toggled.
   */
  toggle(language: string): { rows: StandaloneRow[]; enabledLanguages: string[] } | undefined {
    if (!this.standaloneLanguages.has(language)) {
      return undefined;
    }
    this.rememberOrder();
    const next = this.enabledLanguages();
    if (next.has(language)) {
      next.delete(language);
    } else {
      next.add(language);
    }
    this.selection = next;
    return { rows: this.rows(), enabledLanguages: [...next].sort(compareLabels) };
  }

  /**
   * @returns the rows to display, or an empty list when the standalone catalog is not known yet.
   */
  rows(): StandaloneRow[] {
    if (this.standaloneLanguages.size === 0) {
      return [];
    }
    const enabledLanguages = this.enabledLanguages();
    return buildStandaloneRows(
      this.resolvedStatuses(),
      this.standaloneLanguages,
      enabledLanguages,
      this.selectedAtBuild ?? enabledLanguages
    );
  }

  /**
   * Replaces the enum value of each status with the key of the language. A language that is not in the
   * catalog has no key: its enum value is only used to tell the rows apart.
   */
  private resolvedStatuses(): StandaloneLanguageStatus[] {
    return this.statuses.map(status => {
      const entry = this.catalog.get(status.language);
      return {
        ...status,
        language: entry?.key ?? (status.language == null ? undefined : String(status.language as string | number)),
        name: status.name?.trim() || entry?.name
      };
    });
  }

  resetOrder(): void {
    this.selectedAtBuild = undefined;
  }

  hasCatalog(): boolean {
    return this.standaloneLanguages.size > 0;
  }

  currentEnabled(): string[] {
    return [...this.enabledLanguages()].sort(compareLabels);
  }

  unionEnabled(languages: readonly string[]): string[] {
    const next = this.enabledLanguages();
    for (const language of languages) {
      next.add(language);
    }
    this.selection = next;
    return this.currentEnabled();
  }

  private enabledLanguages(): Set<string> {
    if (this.selection) {
      return new Set([...this.selection].filter(language => this.standaloneLanguages.has(language)));
    }
    return languagesEnabledByStatuses(this.resolvedStatuses(), this.standaloneLanguages);
  }

  private rememberOrder(): void {
    if (this.selectedAtBuild === undefined && this.statuses.length > 0) {
      this.selectedAtBuild = this.enabledLanguages();
    }
  }
}
