/* --------------------------------------------------------------------------------------------
 * SonarLint for VisualStudio Code
 * Copyright (C) SonarSource Sàrl
 * sonarlint@sonarsource.com
 * Licensed under the LGPLv3 License. See LICENSE.txt in the project root for license information.
 * ------------------------------------------------------------------------------------------ */
'use strict';

import { expect } from 'chai';
import { ExtendedServer } from '../../src/lsp/protocol';
import { StandaloneLanguageList, StandaloneSnapshot } from '../../src/standalone/standaloneMode';

const CATALOG = [
  { language: 'CPP', name: 'C++' },
  { language: 'PYTHON', name: 'Python' },
  { language: 'SECRETS', name: 'Secrets' },
  { language: 'TEXT', name: 'Text' }
];

function status(
  language: string,
  pluginName: string,
  state: ExtendedServer.PluginStateDto,
  source: ExtendedServer.ArtifactSourceDto = 'EMBEDDED'
): ExtendedServer.PluginStatusDto {
  return { language, pluginName, state, source };
}

function load(overrides: Partial<StandaloneSnapshot> = {}): StandaloneLanguageList {
  return StandaloneLanguageList.load({ catalog: CATALOG, statuses: [], selection: null, ...overrides });
}

function names(list: StandaloneLanguageList): string[] {
  return list.rows().map(row => row.name);
}

function rowOf(list: StandaloneLanguageList, name: string) {
  return list.rows().find(row => row.name === name);
}

suite('standalone language list rows', () => {
  test('puts the languages enabled at load first, then the other standalone languages, then connected-only languages', () => {
    const list = load({
      statuses: [
        status('AZUREPIPELINES', 'Azure Pipelines', 'DISABLED'),
        status('PYTHON', 'Python', 'DISABLED'),
        status('CPP', 'C++', 'ACTIVE', 'ON_DEMAND'),
        status('SHELL', 'Shell', 'PREMIUM'),
        status('TEXT', 'Text', 'ACTIVE'),
        status('SECRETS', 'Secrets', 'ACTIVE')
      ]
    });

    expect(names(list)).to.deep.equal(['C++', 'Secrets', 'Text', 'Python', 'Azure Pipelines', 'Shell']);
    expect(
      list
        .rows()
        .filter(row => row.connectedOnly)
        .map(row => row.name)
    ).to.deep.equal(['Azure Pipelines', 'Shell']);
    expect(rowOf(list, 'Python')?.actionLabel).to.equal('Enable');
    expect(rowOf(list, 'Secrets')?.actionLabel).to.equal('Disable');
  });

  test('shows a language outside of the catalog in grey without an action, whatever its state', () => {
    const list = load({ statuses: [status('AZUREPIPELINES', 'Azure Pipelines', 'PREMIUM')] });

    expect(list.rows()).to.deep.equal([
      {
        language: 'AZUREPIPELINES',
        name: 'Azure Pipelines',
        connectedOnly: true,
        statusLabel: 'Only with Cloud or Server',
        statusKind: 'muted',
        canRetry: false,
        actionLabel: null
      }
    ]);
  });

  test('hides unsupported languages and premium languages of the catalog', () => {
    const list = load({
      statuses: [status('PYTHON', 'Python', 'PREMIUM'), status('JS', 'JavaScript', 'UNSUPPORTED')]
    });

    expect(list.rows()).to.deep.equal([]);
  });

  test('names a status from the catalog when it comes without a name, and prefers the name of the status', () => {
    const list = load({
      statuses: [
        status('PYTHON', ' ', 'ACTIVE'),
        status('SECRETS', 'Secrets (status)', 'DISABLED'),
        status('ANSIBLE', '', 'ACTIVE')
      ]
    });

    expect(list.rows().map(row => [row.language, row.name, row.connectedOnly])).to.deep.equal([
      ['PYTHON', 'Python', false],
      ['SECRETS', 'Secrets (status)', false],
      ['ANSIBLE', 'ANSIBLE', true]
    ]);
  });

  test('labels each state of an enabled language', () => {
    const list = load({
      statuses: [
        status('CPP', 'C++', 'DOWNLOADING', 'ON_DEMAND'),
        status('SECRETS', 'Secrets', 'FAILED', 'ON_DEMAND'),
        status('TEXT', 'Text', 'FAILED'),
        status('PYTHON', 'Python', 'SYNCED')
      ],
      selection: ['CPP', 'SECRETS', 'TEXT', 'PYTHON']
    });

    expect(rowOf(list, 'C++')).to.include({ statusLabel: 'Installing...', statusKind: 'warning', canRetry: false });
    expect(rowOf(list, 'Secrets')).to.include({ statusLabel: 'Failed', statusKind: 'failed', canRetry: true });
    expect(rowOf(list, 'Text')).to.include({ statusLabel: 'Failed', statusKind: 'failed', canRetry: false });
    expect(rowOf(list, 'Python')).to.include({ statusLabel: 'Synced', statusKind: 'warning', canRetry: false });
  });

  test('shows a language that is not enabled as disabled, without retry, whatever its state', () => {
    const list = load({
      statuses: [status('PYTHON', 'Python', 'FAILED', 'ON_DEMAND')],
      selection: []
    });

    expect(rowOf(list, 'Python')).to.include({
      statusLabel: 'Disabled',
      statusKind: 'disabled',
      canRetry: false,
      actionLabel: 'Enable'
    });
  });
});

suite('standalone language list enablement', () => {
  const statuses = [status('SECRETS', 'Secrets', 'ACTIVE'), status('PYTHON', 'Python', 'DISABLED')];

  test('enables the languages that are not disabled by the statuses when the user never chose', () => {
    expect(load({ statuses }).enabledLanguages()).to.deep.equal(['SECRETS']);
  });

  test('follows the saved selection instead of the statuses, ignoring languages outside the catalog', () => {
    const list = load({
      statuses: [status('SECRETS', 'Secrets', 'ACTIVE'), status('PYTHON', 'Python', 'ACTIVE')],
      selection: ['PYTHON', 'GONE']
    });

    expect(list.enabledLanguages()).to.deep.equal(['PYTHON']);
    expect(rowOf(list, 'Python')?.actionLabel).to.equal('Disable');
    expect(rowOf(list, 'Secrets')?.actionLabel).to.equal('Enable');
  });

  test('follows an empty selection as nothing enabled', () => {
    expect(load({ statuses, selection: [] }).enabledLanguages()).to.deep.equal([]);
  });

  test('keeps a selected language of the catalog that is not shown', () => {
    const list = load({ statuses: [status('PYTHON', 'Python', 'PREMIUM')], selection: ['PYTHON', 'SECRETS'] });

    expect(list.toggle('PYTHON')).to.be.undefined;
    expect(list.enabledLanguages()).to.deep.equal(['PYTHON', 'SECRETS']);
  });
});

suite('standalone language list updates', () => {
  const statuses = [
    status('PYTHON', 'Python', 'DISABLED'),
    status('SECRETS', 'Secrets', 'ACTIVE'),
    status('CPP', 'C++', 'DOWNLOADING', 'ON_DEMAND'),
    status('SHELL', 'Shell', 'PREMIUM')
  ];

  test('toggling flips the language and keeps the order of the load', () => {
    const list = load({ statuses });
    expect(names(list)).to.deep.equal(['C++', 'Secrets', 'Python', 'Shell']);

    const enabled = list.toggle('PYTHON');
    expect(enabled?.enabledLanguages()).to.deep.equal(['CPP', 'PYTHON', 'SECRETS']);
    expect(names(enabled!)).to.deep.equal(['C++', 'Secrets', 'Python', 'Shell']);
    expect(rowOf(enabled!, 'Python')).to.include({ actionLabel: 'Disable', statusLabel: 'Disabled' });

    const disabled = enabled?.toggle('SECRETS');
    expect(disabled?.enabledLanguages()).to.deep.equal(['CPP', 'PYTHON']);
    expect(names(disabled!)).to.deep.equal(['C++', 'Secrets', 'Python', 'Shell']);
    expect(rowOf(disabled!, 'Secrets')?.actionLabel).to.equal('Enable');
  });

  test('toggling does not change the list it is called on', () => {
    const list = load({ statuses });

    list.toggle('PYTHON');

    expect(list.enabledLanguages()).to.deep.equal(['CPP', 'SECRETS']);
  });

  test('refuses to toggle a language that is not a standalone language', () => {
    const list = load({ statuses: [...statuses, status('ANSIBLE', 'Ansible', 'ACTIVE')] });

    expect(list.toggle('ANSIBLE')).to.be.undefined;
    expect(list.toggle('SHELL')).to.be.undefined;
    expect(list.toggle('NOT_A_LANGUAGE')).to.be.undefined;
  });

  test('retries a failed on-demand language once until the next statuses', () => {
    const statuses = [
      status('CPP', 'C++', 'FAILED', 'ON_DEMAND'),
      status('SECRETS', 'Secrets', 'FAILED', 'EMBEDDED'),
      status('PYTHON', 'Python', 'ACTIVE'),
      status('TEXT', 'Text', 'FAILED', 'ON_DEMAND'),
      status('SHELL', 'Shell', 'PREMIUM')
    ];
    const list = load({ statuses, selection: ['CPP', 'SECRETS', 'PYTHON'] });

    const requested = list.retry('CPP');

    expect(requested).to.not.be.undefined;
    expect(rowOf(requested!, 'C++')?.canRetry).to.be.false;
    expect(rowOf(list, 'C++')?.canRetry).to.be.true;
    expect(requested!.retry('CPP')).to.be.undefined;
    expect(requested!.toggle('PYTHON')?.retry('CPP')).to.be.undefined;
    expect(requested!.withStatuses(statuses).retry('CPP')).to.not.be.undefined;
    ['SECRETS', 'PYTHON', 'TEXT', 'SHELL', 'NOT_A_LANGUAGE'].forEach(language =>
      expect(list.retry(language), language).to.be.undefined
    );
  });

  test('a status push updates the state in place and keeps the selection and the order', () => {
    const list = load({
      statuses: [status('CPP', 'C++', 'FAILED', 'ON_DEMAND'), status('SECRETS', 'Secrets', 'SYNCED')]
    });
    expect(rowOf(list, 'C++')).to.include({ statusLabel: 'Failed', canRetry: true });
    expect(rowOf(list, 'Secrets')?.statusKind).to.equal('warning');

    const updated = list.withStatuses([
      status('SECRETS', 'Secrets', 'SYNCED'),
      status('CPP', 'C++', 'ACTIVE', 'ON_DEMAND')
    ]);

    expect(names(updated)).to.deep.equal(['C++', 'Secrets']);
    expect(rowOf(updated, 'C++')).to.include({
      statusLabel: 'Active',
      statusKind: 'active',
      canRetry: false,
      actionLabel: 'Disable'
    });
  });

  test('a status push keeps the toggled selection over the new statuses', () => {
    const toggled = load({ statuses })
      .toggle('PYTHON')!
      .withStatuses([status('SECRETS', 'Secrets', 'DISABLED'), status('PYTHON', 'Python', 'DISABLED')]);

    expect(toggled.rows().every(row => row.actionLabel === 'Disable')).to.be.true;
  });

  test('a status push follows the new statuses while the user never chose', () => {
    const list = load({ statuses }).withStatuses([
      status('SECRETS', 'Secrets', 'DISABLED'),
      status('PYTHON', 'Python', 'ACTIVE')
    ]);

    expect(list.enabledLanguages()).to.deep.equal(['PYTHON']);
  });

  test('a selection refresh replaces the selection, keeps the order and returns to the statuses on null', () => {
    const list = load({ statuses });

    const chosen = list.withSelection(['PYTHON']);
    expect(chosen.enabledLanguages()).to.deep.equal(['PYTHON']);
    expect(names(chosen)).to.deep.equal(['C++', 'Secrets', 'Python', 'Shell']);

    expect(chosen.withSelection(null).enabledLanguages()).to.deep.equal(['CPP', 'SECRETS']);
  });

  test('a new load takes a new order', () => {
    const rebuilt = load({
      statuses: [status('SECRETS', 'Secrets', 'DISABLED'), status('PYTHON', 'Python', 'ACTIVE')]
    });

    expect(names(rebuilt)).to.deep.equal(['Python', 'Secrets']);
  });
});
