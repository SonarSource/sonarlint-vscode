/* --------------------------------------------------------------------------------------------
 * SonarLint for VisualStudio Code
 * Copyright (C) SonarSource Sàrl
 * sonarlint@sonarsource.com
 * Licensed under the LGPLv3 License. See LICENSE.txt in the project root for license information.
 * ------------------------------------------------------------------------------------------ */

'use strict';

import * as vscode from 'vscode';
import type { ExtendedClient } from '../lsp/protocol';
import { listFilesInDirectory } from './fileSystemService';

const WORKSPACE_CONFIG_FILES = new Set(['sonar-project.properties', '.sonarcloud.properties']);
const UTF8_DECODER = new TextDecoder('utf-8', { ignoreBOM: true });

export async function listFilesInFolder(params: ExtendedClient.FolderUriParams): Promise<ExtendedClient.ListFilesInScopeResponse> {
  const folderUri = vscode.Uri.parse(params.folderUri);
  const [sharedConfigFiles, workspaceFiles] = await Promise.all([
    listDotSonarLintFiles(folderUri),
    listFilesInDirectory(folderUri)
  ]);

  const configContents = new Map<vscode.Uri, string>();
  await Promise.all(workspaceFiles.filter(({ fileName }) => WORKSPACE_CONFIG_FILES.has(fileName)).map(async ({ uri }) => {
    configContents.set(uri, await readFileContent(uri));
  }));

  const foundWorkspaceFiles = workspaceFiles.map(({ fileName, uri }) => ({
    fileName,
    filePath: uri.fsPath,
    content: configContents.get(uri) ?? null
  }));
  return { foundFiles: [...sharedConfigFiles, ...foundWorkspaceFiles] };
}

async function listDotSonarLintFiles(folderUri: vscode.Uri): Promise<ExtendedClient.FoundFileDto[]> {
  const dotSonarLintUri = vscode.Uri.joinPath(folderUri, '.sonarlint');
  try {
    // Avoid logging a directory read error when the folder does not exist.
    const stats = await vscode.workspace.fs.stat(dotSonarLintUri);
    if ((stats.type & vscode.FileType.Directory) === 0) {
      return [];
    }

    const entries = await vscode.workspace.fs.readDirectory(dotSonarLintUri);
    const foundFiles: ExtendedClient.FoundFileDto[] = [];
    for (const [fileName, type] of entries) {
      if (type === vscode.FileType.File) {
        const uri = vscode.Uri.joinPath(dotSonarLintUri, fileName);
        const content = fileName.endsWith('.json') ? await readFileContent(uri) : null;
        foundFiles.push({ fileName, filePath: uri.fsPath, content });
      }
    }
    return foundFiles;
  } catch {
    return [];
  }
}

async function readFileContent(uri: vscode.Uri): Promise<string> {
  return UTF8_DECODER.decode(await vscode.workspace.fs.readFile(uri));
}
