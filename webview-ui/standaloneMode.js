/* --------------------------------------------------------------------------------------------
 * SonarLint for VisualStudio Code
 * Copyright (C) SonarSource Sàrl
 * sonarlint@sonarsource.com
 * Licensed under the LGPLv3 License. See LICENSE.txt in the project root for license information.
 * ------------------------------------------------------------------------------------------ */
'use strict';

const vscode = acquireVsCodeApi();
const languages = document.getElementById('languages');

window.addEventListener('message', event => {
  if (event.origin && !event.origin.startsWith('vscode-webview://')) {
    return;
  }
  if (event.data?.command === 'show') {
    render(event.data.rows ?? []);
  } else if (event.data?.command === 'error') {
    renderError();
  }
});

function render(rows) {
  languages.replaceChildren();
  if (rows.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'empty';
    empty.textContent = 'No languages to show.';
    languages.appendChild(empty);
    return;
  }
  for (const row of rows) {
    languages.appendChild(renderRow(row));
  }
}

function renderError() {
  languages.replaceChildren();
  const error = document.createElement('p');
  error.className = 'error';
  error.textContent = 'Could not load the languages. Close and reopen this view to try again.';
  languages.appendChild(error);
}

function renderRow(row) {
  const item = document.createElement('div');
  item.className = row.connectedOnly ? 'row connected-only' : 'row';

  const text = document.createElement('div');
  text.className = 'text';
  const name = document.createElement('div');
  name.className = 'name';
  name.textContent = row.name;
  const status = document.createElement('div');
  status.className = `status status-${row.statusKind}`;
  const dot = document.createElement('span');
  dot.className = 'dot';
  const label = document.createElement('span');
  label.textContent = row.statusLabel;
  status.append(dot, label);
  text.append(name, status);

  const actions = document.createElement('div');
  actions.className = 'actions';
  if (row.canRetry) {
    actions.appendChild(button('Retry', 'retry', () => vscode.postMessage({ command: 'retry', language: row.language })));
  }
  if (row.actionLabel) {
    actions.appendChild(
      button(row.actionLabel, 'toggle', () => vscode.postMessage({ command: 'toggle', language: row.language }))
    );
  }

  item.append(text, actions);
  return item;
}

function button(label, className, onClick) {
  const element = document.createElement('button');
  element.type = 'button';
  element.className = className;
  element.textContent = label;
  element.addEventListener('click', onClick);
  return element;
}

document.addEventListener('DOMContentLoaded', () => vscode.postMessage({ command: 'ready' }));
