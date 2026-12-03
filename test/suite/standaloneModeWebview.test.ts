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

interface RenderedRow {
  name: string;
  status: string;
  statusClass: string;
  connectedOnly: boolean;
  buttons: string[];
}

const ROWS = [
  {
    language: 'CPP',
    name: 'C++',
    connectedOnly: false,
    enabled: true,
    statusLabel: 'Failed',
    statusKind: 'failed',
    canRetry: true,
    actionLabel: 'Disable'
  },
  {
    language: 'PYTHON',
    name: 'Python',
    connectedOnly: false,
    enabled: false,
    statusLabel: 'Disabled',
    statusKind: 'disabled',
    canRetry: false,
    actionLabel: 'Enable'
  },
  {
    language: 'SHELL',
    name: 'Shell',
    connectedOnly: true,
    enabled: false,
    statusLabel: 'Only with Cloud or Server',
    statusKind: 'muted',
    canRetry: false,
    actionLabel: null
  }
];

suite('Standalone mode webview', () => {
  test('renders the disclaimer, status colors and Enable, Disable and Retry buttons', async () => {
    const rendered = await render(ROWS);

    expect(rendered.disclaimer).to.equal(
      'These settings apply only in standalone mode, when not connected to SonarQube Server or Cloud.'
    );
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
});

async function render(rows: typeof ROWS): Promise<{ disclaimer: string; rows: RenderedRow[]; actions: Array<{ command: string; language: string }> }> {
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
      if (event.data.command !== 'show') return;
      setTimeout(() => {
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
        rows: renderedRows
      });
      }, 0);
    });
  </script>`;
  let listener: vscode.Disposable;
  try {
    const rendered = new Promise<{ disclaimer: string; rows: RenderedRow[]; actions: Array<{ command: string; language: string }> }>(resolve => {
      listener = panel.webview.onDidReceiveMessage(message => {
        if (message.command === 'ready') {
          void panel.webview.postMessage({ command: 'show', rows });
        } else if (message.command === 'toggle' || message.command === 'retry') {
          actions.push({ command: message.command, language: message.language });
        } else if (message.command === 'rendered') {
          resolve({ disclaimer: message.disclaimer, rows: message.rows, actions });
        }
      });
    });
    const cspSource = panel.webview.cspSource;
    panel.webview.html = fs.readFileSync(path.join(root, 'webview-ui/standaloneMode.html'), 'utf8')
      .replaceAll('{{cspSource}}', cspSource)
      .replace(`script-src ${cspSource}`, `script-src ${cspSource} 'nonce-${nonce}'`)
      .replace('{{styleSrc}}', panel.webview.asWebviewUri(vscode.Uri.file(path.join(root, 'styles/standaloneMode.css'))).toString())
      .replace('{{scriptSrc}}', panel.webview.asWebviewUri(vscode.Uri.file(path.join(root, 'webview-ui/standaloneMode.js'))).toString())
      .replace('</body>', probe + '</body>');
    return await rendered;
  } finally {
    listener?.dispose();
    panel.dispose();
  }
}
