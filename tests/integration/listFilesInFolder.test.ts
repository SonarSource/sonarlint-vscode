/* --------------------------------------------------------------------------------------------
 * SonarLint for VisualStudio Code
 * Copyright (C) SonarSource Sàrl
 * Licensed under the LGPLv3 License. See LICENSE.txt in the project root for license information.
 * ------------------------------------------------------------------------------------------ */

import { expect } from 'chai';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as VSCode from 'vscode';
import { listFilesInFolder } from '../../src/fileSystem/listFilesInFolder';

const fs = VSCode.workspace.fs;

suite('List files in folder', () => {
  let folder: VSCode.Uri;

  setup(async () => {
    folder = VSCode.Uri.file(await mkdtemp(join(tmpdir(), 'sonarlint-file-list-')));
  });

  teardown(async () => {
    await fs.delete(folder, { recursive: true });
  });

  test('Returns an empty response for a missing directory', async () => {
    const missingFolder = VSCode.Uri.joinPath(folder, 'missing');

    expect(await listFilesInFolder({ folderUri: missingFolder.toString() })).to.deep.equal({ foundFiles: [] });
  });

  test('Repeated and overlapping requests each return the current files once', async () => {
    const bindingFiles = [
      { path: 'sonar-project.properties', content: 'sonar.projectKey=example' },
      { path: '.sonarcloud.properties', content: 'sonar.organization=example' },
      { path: '.sonarlint/connectedMode.json', content: '{"projectKey":"example"}' },
      { path: '.sonarlint/MySolution.json', content: '{"ProjectKey":"example"}' }
    ];
    const deletedFile = VSCode.Uri.joinPath(folder, 'deleted.ts');
    const originalFile = VSCode.Uri.joinPath(folder, 'src/original.ts');
    const renamedFile = VSCode.Uri.joinPath(folder, 'src/renamed.ts');
    const excludedFile = VSCode.Uri.joinPath(folder, 'node_modules/ignored.ts');
    const params = { folderUri: folder.toString() };

    for (const directory of ['src', '.sonarlint', 'node_modules']) {
      await fs.createDirectory(VSCode.Uri.joinPath(folder, directory));
    }
    for (const { path, content } of bindingFiles) {
      await fs.writeFile(VSCode.Uri.joinPath(folder, path), Buffer.from(content));
    }
    await fs.writeFile(deletedFile, Buffer.from('const deleted = true;'));
    await fs.writeFile(originalFile, Buffer.from('const original = true;'));
    await fs.writeFile(excludedFile, Buffer.from('const ignored = true;'));

    const expectedBindingFiles = bindingFiles.map(({ path, content }) => ({
      fileName: path.split('/').pop(),
      filePath: VSCode.Uri.joinPath(folder, path).fsPath,
      content
    }));
    const expectedFiles = [
      ...expectedBindingFiles,
      { fileName: 'deleted.ts', filePath: deletedFile.fsPath, content: null },
      { fileName: 'original.ts', filePath: originalFile.fsPath, content: null }
    ];

    const firstListing = await listFilesInFolder(params);
    const [secondListing, thirdListing] = await Promise.all([listFilesInFolder(params), listFilesInFolder(params)]);

    for (const { foundFiles } of [firstListing, secondListing, thirdListing]) {
      expect(foundFiles).to.have.deep.members(expectedFiles);
    }

    await fs.delete(deletedFile);
    await fs.rename(originalFile, renamedFile);
    const updatedListing = await listFilesInFolder(params);
    expect(updatedListing.foundFiles).to.have.deep.members([
      ...expectedBindingFiles,
      { fileName: 'renamed.ts', filePath: renamedFile.fsPath, content: null }
    ]);
  });

  test('Reads binding configuration with the workspace file URI scheme and authority', async () => {
    const remoteFolder = VSCode.Uri.parse('sonarlint-file-list-test://remote/workspace');
    const configFile = VSCode.Uri.joinPath(remoteFolder, 'sonar-project.properties');
    const content = 'sonar.projectKey=example';
    const configBytes = Buffer.from(content);
    const readOnly = () => { throw VSCode.FileSystemError.NoPermissions(); };
    const onDidChangeFile = new VSCode.EventEmitter<VSCode.FileChangeEvent[]>();
    const provider = VSCode.workspace.registerFileSystemProvider(remoteFolder.scheme, {
      onDidChangeFile: onDidChangeFile.event,
      watch: () => new VSCode.Disposable(() => {}),
      stat: uri => {
        if (uri.toString() === remoteFolder.toString()) {
          return { type: VSCode.FileType.Directory, ctime: 0, mtime: 0, size: 0 };
        }
        if (uri.toString() === configFile.toString()) {
          return { type: VSCode.FileType.File, ctime: 0, mtime: 0, size: configBytes.length };
        }
        throw VSCode.FileSystemError.FileNotFound(uri);
      },
      readDirectory: uri => {
        expect(uri.toString()).to.equal(remoteFolder.toString());
        return [['sonar-project.properties', VSCode.FileType.File]];
      },
      readFile: uri => {
        expect(uri.toString()).to.equal(configFile.toString());
        return configBytes;
      },
      createDirectory: readOnly,
      delete: readOnly,
      rename: readOnly,
      writeFile: readOnly
    }, { isReadonly: true });

    try {
      const { foundFiles } = await listFilesInFolder({ folderUri: remoteFolder.toString() });

      expect(foundFiles).to.deep.equal([{ fileName: 'sonar-project.properties', filePath: configFile.fsPath, content }]);
    } finally {
      provider.dispose();
      onDidChangeFile.dispose();
    }
  });
});
