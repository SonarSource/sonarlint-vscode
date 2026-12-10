/* --------------------------------------------------------------------------------------------
 * SonarLint for VisualStudio Code
 * Copyright (C) SonarSource Sàrl
 * sonarlint@sonarsource.com
 * Licensed under the LGPLv3 License. See LICENSE.txt in the project root for license information.
 * ------------------------------------------------------------------------------------------ */

'use strict';

import * as vscode from 'vscode';
import { logToSonarLintOutput } from '../util/logging';

export interface ListedFile {
  fileName: string;
  uri: vscode.Uri;
}

const EXCLUDED_FOLDER_NAMES = new Set(['.sonarlint', '.git', 'node_modules', '.DS_Store']);

export async function listFilesInDirectory(directory: vscode.Uri): Promise<ListedFile[]> {
  const files: ListedFile[] = [];
  await collectFiles(directory, files);
  return files;
}

async function collectFiles(directory: vscode.Uri, files: ListedFile[]): Promise<void> {
  try {
    const entries = await vscode.workspace.fs.readDirectory(directory);
    for (const [name, type] of entries) {
      if (type === vscode.FileType.File) {
        files.push({ fileName: name, uri: vscode.Uri.joinPath(directory, name) });
      } else if (type === vscode.FileType.Directory && !EXCLUDED_FOLDER_NAMES.has(name)) {
        await collectFiles(vscode.Uri.joinPath(directory, name), files);
      }
    }
  } catch (error) {
    logToSonarLintOutput(`Error encountered while listing files recursively, ${error}`);
  }
}
