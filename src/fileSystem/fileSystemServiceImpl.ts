/* --------------------------------------------------------------------------------------------
 * SonarLint for VisualStudio Code
 * Copyright (C) SonarSource Sàrl
 * sonarlint@sonarsource.com
 * Licensed under the LGPLv3 License. See LICENSE.txt in the project root for license information.
 * ------------------------------------------------------------------------------------------ */

'use strict';

import * as vscode from 'vscode';
import { Uri } from 'vscode';
import { logToSonarLintOutput } from '../util/logging';
import { FileSystemService } from './fileSystemService';
import { FileSystemSubscriber } from './fileSystemSubscriber';

type FileVisitor = (fileName: string, fileUri: Uri) => void;

export class FileSystemServiceImpl implements FileSystemService {
  private static _instance: FileSystemServiceImpl;
  // .sonarlint folder is handled separately; We are not interested in other folders;
  private static readonly EXCLUDED_FOLDER_NAMES : string[] = ['.sonarlint', '.git', 'node_modules', '.DS_Store']
  listeners= [];

  static init(): void {
    FileSystemServiceImpl._instance = new FileSystemServiceImpl();
  }

  static get instance() : FileSystemServiceImpl {
    return FileSystemServiceImpl._instance;
  }

  subscribe(listener: FileSystemSubscriber) {
    this.listeners.push(listener);
  }

  public crawlDirectory(uri: Uri, visitFile?: FileVisitor): Promise<void> {
    const configScopeUri = uri.toString();
    return this.listFilesRecursively(uri, (fileName, fileUri) => {
      this.listeners.forEach(listener => listener.onFile(configScopeUri, fileName, fileUri));
      visitFile?.(fileName, fileUri);
    });
  }

  private async listFilesRecursively(currentDirectory: Uri, visitFile: FileVisitor): Promise<void> {
    try {
      const files = await vscode.workspace.fs.readDirectory(currentDirectory);
      for (const [name, type] of files) {
        const fullFileUri = vscode.Uri.joinPath(currentDirectory, name);

        if (type === vscode.FileType.File) {
          visitFile(name, fullFileUri);
        }
        if (type === vscode.FileType.Directory && !FileSystemServiceImpl.EXCLUDED_FOLDER_NAMES.includes(name)) {
          await this.listFilesRecursively(fullFileUri, visitFile);
        }
      }
    } catch (error) {
      logToSonarLintOutput(`Error encountered while listing files recursively, ${error}`);
    }
  }

  async didRemoveWorkspaceFolder(folder: vscode.WorkspaceFolder) {
    for(const listener of this.listeners) {
      listener.didRemoveWorkspaceFolder(folder.uri);
    }
  }

  didAddWorkspaceFolder(folder: vscode.WorkspaceFolder): Promise<void> {
    return this.crawlDirectory(folder.uri);
  }
}
