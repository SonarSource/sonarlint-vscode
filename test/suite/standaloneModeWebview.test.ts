/* --------------------------------------------------------------------------------------------
 * SonarLint for VisualStudio Code
 * Copyright (C) SonarSource Sàrl
 * sonarlint@sonarsource.com
 * Licensed under the LGPLv3 License. See LICENSE.txt in the project root for license information.
 * ------------------------------------------------------------------------------------------ */
'use strict';

import { expect } from 'chai';
import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { STANDALONE_DISCLAIMER, StandaloneRow } from '../../src/standalone/standaloneMode';

interface Rendered {
  disclaimer: string;
  error: string | undefined;
  rows: RenderedRow[];
  actions: Array<{ command: string; language: string }>;
}

interface RenderedRow {
  name: string;
  status: string;
  statusClass: string;
  connectedOnly: boolean;
  buttons: string[];
}

const ROWS: StandaloneRow[] = [
  {
    language: 'CPP',
    name: 'C++',
    connectedOnly: false,
    statusLabel: 'Failed',
    statusKind: 'failed',
    canRetry: true,
    actionLabel: 'Disable'
  },
  {
    language: 'PYTHON',
    name: 'Python',
    connectedOnly: false,
    statusLabel: 'Disabled',
    statusKind: 'disabled',
    canRetry: false,
    actionLabel: 'Enable'
  },
  {
    language: 'SHELL',
    name: 'Shell',
    connectedOnly: true,
    statusLabel: 'Only with Cloud or Server',
    statusKind: 'muted',
    canRetry: false,
    actionLabel: null
  }
];

suite('Standalone mode webview', function () {
  this.timeout(15_000);

  test('renders the disclaimer, status colors and Retry, Enable and Disable buttons', async () => {
    const rendered = await render({ command: 'show', rows: ROWS });

    expect(rendered.disclaimer).to.equal(STANDALONE_DISCLAIMER);
    expect(rendered.rows).to.deep.equal([
      { name: 'C++', status: 'Failed', statusClass: 'status status-failed', connectedOnly: false, buttons: ['Retry', 'Disable'] },
      { name: 'Python', status: 'Disabled', statusClass: 'status status-disabled', connectedOnly: false, buttons: ['Enable'] },
      { name: 'Shell', status: 'Only with Cloud or Server', statusClass: 'status status-muted', connectedOnly: true, buttons: [] }
    ]);
    expect(rendered.actions).to.deep.equal([
      { command: 'retry', language: 'CPP' },
      { command: 'toggle', language: 'CPP' },
      { command: 'toggle', language: 'PYTHON' }
    ]);
  });

  test('renders an error instead of an empty list when the languages could not be loaded', async () => {
    const rendered = await render({ command: 'error' });

    expect(rendered.error).to.equal('Could not load the languages. Close and reopen this view to try again.');
    expect(rendered.rows).to.deep.equal([]);
  });
});

async function render(payload: { command: 'show'; rows: StandaloneRow[] } | { command: 'error' }): Promise<Rendered> {
  const root = path.resolve(__dirname, '../../..');
  const panel = vscode.window.createWebviewPanel(
    'standaloneModeTest',
    'Standalone mode test',
    { viewColumn: vscode.ViewColumn.One, preserveFocus: true },
    { enableScripts: true, localResourceRoots: [vscode.Uri.file(root)] }
  );
  const nonce = randomUUID();
  const actions: Array<{ command: string; language: string }> = [];
  const probe = `<script nonce="${nonce}">
    window.addEventListener('message', event => {
      if (event.data.command !== 'show' && event.data.command !== 'error') return;
      const renderedRows = Array.from(document.querySelectorAll('.row')).map(row => ({
        name: row.querySelector('.name')?.textContent,
        status: row.querySelector('.status')?.textContent,
        statusClass: row.querySelector('.status')?.className,
        connectedOnly: row.classList.contains('connected-only'),
        buttons: Array.from(row.querySelectorAll('button')).map(button => button.textContent)
      }));
      document.querySelectorAll('button').forEach(button => button.click());
      vscode.postMessage({
        command: 'rendered',
        disclaimer: document.querySelector('.disclaimer')?.textContent?.trim(),
        error: document.querySelector('.error')?.textContent?.trim(),
        rows: renderedRows
      });
    });
  </script>`;
  let listener: vscode.Disposable;
  try {
    const rendered = new Promise<Rendered>(resolve => {
      listener = panel.webview.onDidReceiveMessage(message => {
        if (message.command === 'ready') {
          void panel.webview.postMessage(payload);
        } else if (message.command === 'toggle' || message.command === 'retry') {
          actions.push({ command: message.command, language: message.language });
        } else if (message.command === 'rendered') {
          resolve({ disclaimer: message.disclaimer, error: message.error, rows: message.rows, actions });
        }
      });
    });
    const cspSource = panel.webview.cspSource;
    panel.webview.html = fs.readFileSync(path.join(root, 'webview-ui/standaloneMode.html'), 'utf8')
      .replaceAll('{{cspSource}}', cspSource)
      .replace(`script-src ${cspSource}`, `script-src ${cspSource} 'nonce-${nonce}'`)
      .replace('{{disclaimer}}', STANDALONE_DISCLAIMER)
      .replace('{{styleSrc}}', panel.webview.asWebviewUri(vscode.Uri.file(path.join(root, 'styles/standaloneMode.css'))).toString())
      .replace('{{scriptSrc}}', panel.webview.asWebviewUri(vscode.Uri.file(path.join(root, 'webview-ui/standaloneMode.js'))).toString())
      .replace('</body>', probe + '</body>');
    return await rendered;
  } finally {
    listener?.dispose();
    panel.dispose();
  }
}
