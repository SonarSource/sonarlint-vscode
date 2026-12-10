/* --------------------------------------------------------------------------------------------
 * SonarLint for VisualStudio Code
 * Copyright (C) SonarSource Sàrl
 * sonarlint@sonarsource.com
 * Licensed under the LGPLv3 License. See LICENSE.txt in the project root for license information.
 * ------------------------------------------------------------------------------------------ */
'use strict';

import { expect } from 'chai';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  StandaloneLanguageEntry,
  StandaloneLanguageList,
  buildStandaloneRows,
  languagesEnabledByStatuses
} from '../../src/standalone/standaloneMode';

const standalone = new Set(['CPP', 'PYTHON', 'SECRETS', 'TEXT']);

function catalog(...languages: string[]): StandaloneLanguageEntry[] {
  return languages.map(language => ({ language, name: language }));
}

suite('standalone mode rows', () => {
  test('puts languages enabled when the view was built first, then the other standalone languages, then connected-only languages', () => {
    const rows = buildStandaloneRows(
      [
        status('AZUREPIPELINES', 'Azure Pipelines', 'DISABLED', 'EMBEDDED'),
        status('PYTHON', 'Python', 'DISABLED', 'EMBEDDED'),
        status('CPP', 'C++', 'ACTIVE', 'ON_DEMAND'),
        status('SHELL', 'Shell', 'PREMIUM', 'EMBEDDED'),
        status('TEXT', 'Text', 'ACTIVE', 'EMBEDDED'),
        status('SECRETS', 'Secrets', 'ACTIVE', 'EMBEDDED')
      ],
      standalone,
      new Set(['CPP', 'SECRETS', 'TEXT']),
      new Set(['CPP', 'SECRETS', 'TEXT'])
    );

    expect(rows.map(row => row.name)).to.deep.equal(['C++', 'Secrets', 'Text', 'Python', 'Azure Pipelines', 'Shell']);
    expect(rows.filter(row => row.connectedOnly).map(row => row.name)).to.deep.equal(['Azure Pipelines', 'Shell']);
    expect(rows.find(row => row.name === 'Python')?.actionLabel).to.equal('Enable');
    expect(rows.find(row => row.name === 'Secrets')?.actionLabel).to.equal('Disable');
  });

  test('keeps a language in its original group after it is turned off', () => {
    const rows = buildStandaloneRows(
      [status('SECRETS', 'Secrets', 'DISABLED', 'EMBEDDED'), status('PYTHON', 'Python', 'ACTIVE', 'EMBEDDED')],
      standalone,
      new Set(['PYTHON']),
      new Set(['SECRETS'])
    );

    expect(rows.map(row => row.name)).to.deep.equal(['Secrets', 'Python']);
    expect(rows[0].statusLabel).to.equal('Disabled');
    expect(rows[0].statusKind).to.equal('disabled');
  });

  test('shows a connected-only language in grey without an action', () => {
    const rows = buildStandaloneRows(
      [status('AZUREPIPELINES', 'Azure Pipelines', 'PREMIUM', 'EMBEDDED')],
      standalone,
      new Set(),
      new Set()
    );

    expect(rows).to.have.length(1);
    expect(rows[0].connectedOnly).to.equal(true);
    expect(rows[0].statusLabel).to.equal('Only with Cloud or Server');
    expect(rows[0].statusKind).to.equal('muted');
    expect(rows[0].actionLabel).to.be.null;
    expect(rows[0].canRetry).to.equal(false);
  });

  test('labels a download as Installing and offers Retry only for a failed on-demand analyzer that is enabled', () => {
    const rows = buildStandaloneRows(
      [
        status('CPP', 'C++', 'DOWNLOADING', 'ON_DEMAND'),
        status('SECRETS', 'Secrets', 'FAILED', 'ON_DEMAND'),
        status('TEXT', 'Text', 'FAILED', 'EMBEDDED'),
        status('PYTHON', 'Python', 'FAILED', 'ON_DEMAND')
      ],
      standalone,
      new Set(['CPP', 'SECRETS', 'TEXT']),
      new Set(['CPP', 'SECRETS', 'TEXT'])
    );

    expect(rows.find(row => row.name === 'C++')?.statusLabel).to.equal('Installing...');
    expect(rows.find(row => row.name === 'C++')?.statusKind).to.equal('warning');
    expect(rows.find(row => row.name === 'C++')?.canRetry).to.equal(false);
    expect(rows.find(row => row.name === 'Secrets')?.canRetry).to.equal(true);
    expect(rows.find(row => row.name === 'Secrets')?.statusKind).to.equal('failed');
    expect(rows.find(row => row.name === 'Text')?.canRetry).to.equal(false);
    expect(rows.find(row => row.name === 'Python')?.statusLabel).to.equal('Disabled');
    expect(rows.find(row => row.name === 'Python')?.canRetry).to.equal(false);
  });

  test('hides unsupported languages and premium languages that are in the standalone catalog', () => {
    const rows = buildStandaloneRows(
      [
        status('PYTHON', 'Python', 'PREMIUM', 'EMBEDDED'),
        status('JS', 'JavaScript', 'UNSUPPORTED', 'EMBEDDED'),
        status(undefined, '', 'ACTIVE', 'EMBEDDED')
      ],
      standalone,
      new Set(['PYTHON']),
      new Set()
    );

    expect(rows).to.deep.equal([]);
  });

  test('treats a non-disabled standalone language as enabled', () => {
    const enabled = languagesEnabledByStatuses(
      [status('SECRETS', 'Secrets', 'ACTIVE', 'EMBEDDED'), status('PYTHON', 'Python', 'DISABLED', 'EMBEDDED')],
      standalone
    );

    expect([...enabled]).to.deep.equal(['SECRETS']);
  });

  test('uses the Active, Failed and warning colors from the drawer stylesheet', () => {
    const root = path.resolve(__dirname, '../../..');
    const css = fs.readFileSync(path.join(root, 'styles/standaloneMode.css'), 'utf8');
    const html = fs.readFileSync(path.join(root, 'webview-ui/standaloneMode.html'), 'utf8');

    expect(html).to.contain('These settings apply only in standalone mode, when not connected to SonarQube Server or Cloud.');
    expect(css).to.match(/\.status-active\s*\{[^}]*--vscode-testing-iconPassed/);
    expect(css).to.match(/\.status-failed\s*\{[^}]*--vscode-testing-iconFailed/);
    expect(css).to.match(/\.status-warning\s*\{[^}]*--vscode-editorWarning-foreground/);
    expect(css).to.match(/\.status-disabled\s*\{[^}]*--vscode-foreground/);
    expect(css).to.match(/\.connected-only[\s\S]*--vscode-disabledForeground/);
  });
});

suite('standalone language list', () => {
  test('names the statuses from the catalog and lists the languages outside of it as connected only', () => {
    const list = new StandaloneLanguageList();
    list.setCatalog([
      { language: 'PYTHON', name: 'Python' },
      { language: 'SECRETS', name: 'Secrets' }
    ]);

    const rows = list.applyStatuses(null, [
      { language: 'PYTHON', state: 'ACTIVE', source: 'EMBEDDED' },
      { language: 'SECRETS', name: 'Secrets (status)', state: 'DISABLED', source: 'EMBEDDED' },
      { language: 'ANSIBLE', name: 'Ansible', state: 'ACTIVE', source: 'EMBEDDED' }
    ]);

    expect(rows?.map(row => [row.language, row.name, row.connectedOnly])).to.deep.equal([
      ['PYTHON', 'Python', false],
      ['SECRETS', 'Secrets (status)', false],
      ['ANSIBLE', 'Ansible', true]
    ]);
    expect(list.toggle('SECRETS')?.enabledLanguages).to.include('SECRETS');
    expect(list.toggle('ANSIBLE')).to.be.undefined;
  });

  test('keeps the order from the first standalone snapshot when a language is enabled or disabled', () => {
    const list = new StandaloneLanguageList();
    list.setCatalog(catalog('CPP', 'PYTHON', 'SECRETS'));

    const initial = list.applyStatuses(null, [
      status('PYTHON', 'Python', 'DISABLED', 'EMBEDDED'),
      status('SECRETS', 'Secrets', 'ACTIVE', 'EMBEDDED'),
      status('CPP', 'C++', 'DOWNLOADING', 'ON_DEMAND'),
      status('SHELL', 'Shell', 'PREMIUM', 'EMBEDDED')
    ]);

    expect(initial?.map(row => row.name)).to.deep.equal(['C++', 'Secrets', 'Python', 'Shell']);
    expect(initial?.find(row => row.name === 'C++')?.statusLabel).to.equal('Installing...');

    const enabled = list.toggle('PYTHON');
    expect(enabled?.enabledLanguages).to.deep.equal(['CPP', 'PYTHON', 'SECRETS']);
    expect(enabled?.rows.map(row => row.name)).to.deep.equal(['C++', 'Secrets', 'Python', 'Shell']);
    expect(enabled?.rows.find(row => row.name === 'Python')?.actionLabel).to.equal('Disable');
    expect(enabled?.rows.find(row => row.name === 'Python')?.statusLabel).to.equal('Disabled');

    const disabled = list.toggle('SECRETS');
    expect(disabled?.enabledLanguages).to.deep.equal(['CPP', 'PYTHON']);
    expect(disabled?.rows.map(row => row.name)).to.deep.equal(['C++', 'Secrets', 'Python', 'Shell']);
    expect(disabled?.rows.find(row => row.name === 'Secrets')?.actionLabel).to.equal('Enable');
  });

  test('updates the status in place and ignores a snapshot that belongs to a bound folder', () => {
    const list = new StandaloneLanguageList();
    list.setCatalog(catalog('CPP', 'SECRETS'));
    list.applyStatuses('', [
      status('CPP', 'C++', 'FAILED', 'ON_DEMAND'),
      status('SECRETS', 'Secrets', 'SYNCED', 'EMBEDDED')
    ]);

    expect(list.applyStatuses('file:///bound-project', [
      status('CPP', 'C++', 'ACTIVE', 'EMBEDDED')
    ])).to.be.undefined;
    expect(list.rows().find(row => row.name === 'C++')?.statusLabel).to.equal('Failed');
    expect(list.rows().find(row => row.name === 'C++')?.canRetry).to.equal(true);
    expect(list.rows().find(row => row.name === 'Secrets')?.statusKind).to.equal('warning');

    const updated = list.applyStatuses(null, [
      status('CPP', 'C++', 'ACTIVE', 'ON_DEMAND'),
      status('SECRETS', 'Secrets', 'SYNCED', 'EMBEDDED')
    ]);
    expect(updated?.map(row => row.name)).to.deep.equal(['C++', 'Secrets']);
    expect(updated?.find(row => row.name === 'C++')).to.include({
      statusLabel: 'Active',
      statusKind: 'active',
      canRetry: false,
      actionLabel: 'Disable'
    });
  });

  test('does not show rows or lock their order before the standalone catalog is known', () => {
    const list = new StandaloneLanguageList();

    expect(list.applyStatuses(null, [status('SECRETS', 'Secrets', 'ACTIVE', 'EMBEDDED')])).to.deep.equal([]);

    list.setCatalog(catalog('PYTHON', 'SECRETS'));
    const rows = list.applyStatuses(null, [
      status('PYTHON', 'Python', 'DISABLED', 'EMBEDDED'),
      status('SECRETS', 'Secrets', 'ACTIVE', 'EMBEDDED')
    ]);

    expect(rows?.map(row => [row.name, row.actionLabel])).to.deep.equal([
      ['Secrets', 'Disable'],
      ['Python', 'Enable']
    ]);
  });

  test('computes the enabled languages from the last snapshot when the catalog arrives after it', () => {
    const list = new StandaloneLanguageList();
    list.applyStatuses(null, [
      status('SECRETS', 'Secrets', 'ACTIVE', 'EMBEDDED'),
      status('PYTHON', 'Python', 'ACTIVE', 'EMBEDDED')
    ]);

    list.setCatalog(catalog('PYTHON', 'SECRETS'));

    expect(list.rows().map(row => [row.name, row.actionLabel])).to.deep.equal([
      ['Python', 'Disable'],
      ['Secrets', 'Disable']
    ]);
    expect(list.toggle('SECRETS')?.enabledLanguages).to.deep.equal(['PYTHON']);
  });

  test('lists no rows while the standalone catalog is not known', () => {
    const list = new StandaloneLanguageList();
    list.applyStatuses(null, [status('SECRETS', 'Secrets', 'ACTIVE', 'EMBEDDED')]);

    expect(list.rows()).to.deep.equal([]);

    list.setCatalog(catalog());
    expect(list.rows()).to.deep.equal([]);

    list.setCatalog(catalog('SECRETS'));
    expect(list.rows().map(row => [row.name, row.connectedOnly])).to.deep.equal([['Secrets', false]]);
  });

  test('locks the order when the catalog arrives after the statuses', () => {
    const list = new StandaloneLanguageList();
    list.applyStatuses(null, [
      status('SECRETS', 'Secrets', 'ACTIVE', 'EMBEDDED'),
      status('PYTHON', 'Python', 'DISABLED', 'EMBEDDED')
    ]);

    list.setCatalog(catalog('PYTHON', 'SECRETS'));
    expect(list.rows().map(row => row.name)).to.deep.equal(['Secrets', 'Python']);

    const toggled = list.toggle('PYTHON');
    expect(toggled?.enabledLanguages).to.deep.equal(['PYTHON', 'SECRETS']);
    expect(toggled?.rows.map(row => row.name)).to.deep.equal(['Secrets', 'Python']);
  });

  test('refuses to toggle a language that is only available in connected mode', () => {
    const list = new StandaloneLanguageList();
    list.setCatalog(catalog('SECRETS'));
    list.applyStatuses(null, [
      status('SECRETS', 'Secrets', 'ACTIVE', 'EMBEDDED'),
      status('SHELL', 'Shell', 'PREMIUM', 'EMBEDDED')
    ]);

    expect(list.toggle('SHELL')).to.be.undefined;
    expect(list.toggle('NOT_A_LANGUAGE')).to.be.undefined;
    expect(list.rows().find(row => row.name === 'Shell')?.actionLabel).to.be.null;
  });

  test('captures the order again after the view is disposed', () => {
    const list = new StandaloneLanguageList();
    list.setCatalog(catalog('PYTHON', 'SECRETS'));
    list.applyStatuses(null, [
      status('SECRETS', 'Secrets', 'ACTIVE', 'EMBEDDED'),
      status('PYTHON', 'Python', 'DISABLED', 'EMBEDDED')
    ]);
    list.toggle('PYTHON');
    list.resetOrder();

    const rebuilt = list.applyStatuses(null, [
      status('PYTHON', 'Python', 'ACTIVE', 'EMBEDDED'),
      status('SECRETS', 'Secrets', 'DISABLED', 'EMBEDDED')
    ]);

    expect(rebuilt?.map(row => row.name)).to.deep.equal(['Python', 'Secrets']);
  });

  test('captures the order from the fresh snapshot when the view reloads the catalog first', () => {
    const list = new StandaloneLanguageList();
    list.setCatalog(catalog('PYTHON', 'SECRETS'));
    list.applyStatuses(null, [
      status('SECRETS', 'Secrets', 'ACTIVE', 'EMBEDDED'),
      status('PYTHON', 'Python', 'DISABLED', 'EMBEDDED')
    ]);
    list.resetOrder();

    list.setCatalog(catalog('PYTHON', 'SECRETS'));
    const rebuilt = list.applyStatuses(null, [
      status('PYTHON', 'Python', 'ACTIVE', 'EMBEDDED'),
      status('SECRETS', 'Secrets', 'DISABLED', 'EMBEDDED')
    ]);

    expect(rebuilt?.map(row => row.name)).to.deep.equal(['Python', 'Secrets']);
  });
  test('follows the saved selection instead of the statuses, ignoring languages outside the catalog', () => {
    const list = new StandaloneLanguageList();
    list.setCatalog(catalog('PYTHON', 'SECRETS'));
    list.setSelection(['PYTHON', 'GONE']);

    const rows = list.applyStatuses(null, [
      status('SECRETS', 'Secrets', 'ACTIVE', 'EMBEDDED'),
      status('PYTHON', 'Python', 'ACTIVE', 'EMBEDDED')
    ]);

    expect(rows?.find(row => row.name === 'Python')?.actionLabel).to.equal('Disable');
    expect(rows?.find(row => row.name === 'Secrets')?.actionLabel).to.equal('Enable');
  });

  test('follows the statuses when the user never chose, and keeps the toggled selection afterwards', () => {
    const list = new StandaloneLanguageList();
    list.setCatalog(catalog('PYTHON', 'SECRETS'));
    list.setSelection(null);
    list.applyStatuses(null, [
      status('SECRETS', 'Secrets', 'ACTIVE', 'EMBEDDED'),
      status('PYTHON', 'Python', 'DISABLED', 'EMBEDDED')
    ]);

    expect(list.toggle('PYTHON')?.enabledLanguages).to.deep.equal(['PYTHON', 'SECRETS']);

    const rows = list.applyStatuses(null, [
      status('SECRETS', 'Secrets', 'DISABLED', 'EMBEDDED'),
      status('PYTHON', 'Python', 'DISABLED', 'EMBEDDED')
    ]);
    expect(rows?.every(row => row.actionLabel === 'Disable')).to.be.true;
  });
});

function status(language: string | undefined, name: string, state: string, source: string) {
  return { language, name, state, source };
}
