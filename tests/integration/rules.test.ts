/* --------------------------------------------------------------------------------------------
 * SonarLint for VisualStudio Code
 * Copyright (C) SonarSource Sàrl
 * sonarlint@sonarsource.com
 * Licensed under the LGPLv3 License. See LICENSE.txt in the project root for license information.
 * ------------------------------------------------------------------------------------------ */
'use strict';

import { expect } from 'chai';
import * as vscode from 'vscode';
import { AllRulesTreeDataProvider, allFalse, allTrue } from '../../src/rules/rules';
import { ExtendedServer } from '../../src/lsp/protocol';
import { SETUP_TEARDOWN_HOOK_TIMEOUT } from '../commons';

suite('SonarLint Rules view', () => {
  suiteSetup('reset rules settings', async function() {
    this.timeout(SETUP_TEARDOWN_HOOK_TIMEOUT);
    await vscode.workspace.getConfiguration('sonarlint').update('rules', undefined, vscode.ConfigurationTarget.Global);
  });

  test('should show the whole list of rules grouped by language', async function() {

    const javaRuleKey = 'java:S106';
    // For the rule toggling actions, we use the TreeNode path to avoid notifications.
    // Java stays bundled; Secrets is downloaded and is not in the rules tree here.
    const javaRuleAsNode = { rule: { key: javaRuleKey, activeByDefault: true }};

    await vscode.commands.executeCommand('SonarLint.AllRules.focus');

    await vscode.commands.executeCommand('SonarLint.OpenRuleByKey', javaRuleKey);

    await vscode.commands.executeCommand('SonarLint.OpenStandaloneRuleDesc', javaRuleKey);

    await vscode.commands.executeCommand('SonarLint.DeactivateRule', javaRuleAsNode);

    const rulesAfterDeactivation = vscode.workspace.getConfiguration('sonarlint').get('rules');
    expect(rulesAfterDeactivation[javaRuleKey].level).to.equal('off');

    await vscode.commands.executeCommand('SonarLint.ActivateRule', javaRuleAsNode);

    const rulesAfterReactivation = vscode.workspace.getConfiguration('sonarlint').get('rules');
    expect(rulesAfterReactivation[javaRuleKey]).to.be.undefined;

  }).timeout(10_000);

  suite('reload', () => {
    const javaRule = { key: 'java:S106', name: 'Logging', activeByDefault: true } as ExtendedServer.Rule;

    test('should fetch the rules again only when reloaded, not when refreshed', async () => {
      let fetches = 0;
      const provider = new AllRulesTreeDataProvider(async () => {
        fetches++;
        return {};
      });

      await provider.checkRuleExists('java:S106');
      provider.refresh();
      await provider.checkRuleExists('java:S106');
      expect(fetches).to.equal(1);

      provider.reload();
      await provider.checkRuleExists('java:S106');
      expect(fetches).to.equal(2);
    });

    test('should notify the tree when reloaded', () => {
      const provider = new AllRulesTreeDataProvider(async () => ({}));
      let notifications = 0;
      provider.onDidChangeTreeData(() => notifications++);

      provider.reload();

      expect(notifications).to.equal(1);
    });

    test('should share a single fetch between concurrent callers', async () => {
      let fetches = 0;
      const provider = new AllRulesTreeDataProvider(async () => {
        fetches++;
        return { java: [javaRule] };
      });

      await Promise.all([provider.getChildren(undefined), provider.getChildren(undefined)]);

      expect(fetches).to.equal(1);
    });

    test('should not let a fetch started before a reload overwrite the reloaded rules', async () => {
      const responses: Array<(rules: ExtendedServer.RulesResponse) => void> = [];
      const provider = new AllRulesTreeDataProvider(
        () => new Promise<ExtendedServer.RulesResponse>(resolve => responses.push(resolve))
      );

      const stale = provider.getChildren(undefined);
      provider.reload();
      const fresh = provider.getChildren(undefined);
      responses[1]({ java: [javaRule], python: [] });
      responses[0]({ java: [javaRule] });
      await stale;
      await fresh;

      const roots = await provider.getChildren(undefined);
      expect(roots.map(node => node.label)).to.deep.equal(['java', 'python']);
    });

    test('should show no rules for a language that disappeared on reload', async () => {
      let response: ExtendedServer.RulesResponse = { java: [javaRule] };
      const provider = new AllRulesTreeDataProvider(async () => response);
      const [javaNode] = await provider.getChildren(undefined);

      response = {};
      provider.reload();

      expect(await provider.getChildren(javaNode)).to.deep.equal([]);
    });

    test('should fetch again after a failed fetch', async () => {
      let fetches = 0;
      const provider = new AllRulesTreeDataProvider(async () => {
        fetches++;
        if (fetches === 1) {
          throw new Error('backend not ready');
        }
        return { java: [javaRule] };
      });

      await provider.getChildren(undefined).catch(() => undefined);
      const roots = await provider.getChildren(undefined);

      expect(roots).to.have.length(1);
      expect(fetches).to.equal(2);
    });
  });

  suite('allTrue', () => {
    test('should return false on empty', () => {
      expect(allTrue([])).to.be.false;
    });
    test('should return false on array that contains at least one false', () => {
      expect(allTrue([ true, false, true ])).to.be.false;
    });
    test('should return true on array that contains all true', () => {
      expect(allTrue([ true, true, true ])).to.be.true;
    });
  });

  suite('allFalse', () => {
    test('should return true on empty', () => {
      expect(allFalse([])).to.be.true;
    });
    test('should return false on array that contains at least one true', () => {
      expect(allFalse([ true, false, true ])).to.be.false;
    });
    test('should return false on array that contains all false', () => {
      expect(allFalse([ false, false, false ])).to.be.true;
    });
  });

  suiteTeardown('reset rules settings', async function() {
    this.timeout(SETUP_TEARDOWN_HOOK_TIMEOUT);
    await vscode.workspace.getConfiguration('sonarlint').update('rules', undefined, vscode.ConfigurationTarget.Global);
  });
});
