/* --------------------------------------------------------------------------------------------
 * SonarLint for VisualStudio Code
 * Copyright (C) SonarSource Sàrl
 * sonarlint@sonarsource.com
 * Licensed under the LGPLv3 License. See LICENSE.txt in the project root for license information.
 * ------------------------------------------------------------------------------------------ */
'use strict';

import { buildAssetsUrl, sha256, toJrePlatform } from '../../src/java/jre';
import { expect } from 'chai';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

suite('jre', () => {
  suite('buildAssetsUrl', () => {
    test('should query latest Temurin JRE for the platform', () => {
      expect(buildAssetsUrl(21, { os: 'linux', architecture: 'x64' })).equal(
        'https://api.adoptium.net/v3/assets/latest/21/hotspot?os=linux&architecture=x64&image_type=jre&vendor=eclipse'
      );
    });
  });

  suite('toJrePlatform', () => {
    test('should map supported platforms', () => {
      expect(toJrePlatform('win32', 'x64')).deep.equal({ os: 'windows', architecture: 'x64' });
      expect(toJrePlatform('darwin', 'arm64')).deep.equal({ os: 'mac', architecture: 'aarch64' });
      expect(toJrePlatform('linux', 'arm64')).deep.equal({ os: 'linux', architecture: 'aarch64' });
      expect(toJrePlatform('alpine', 'x64')).deep.equal({ os: 'alpine-linux', architecture: 'x64' });
    });

    test('should return undefined for unsupported platforms', () => {
      expect(toJrePlatform('freebsd', 'x64')).to.be.undefined;
      expect(toJrePlatform('linux', 'ia32')).to.be.undefined;
    });
  });

  suite('sha256', () => {
    test('should compute file checksum', async () => {
      const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jre-test-'));
      const file = path.join(tempDir, 'archive');
      fs.writeFileSync(file, 'hello');
      try {
        expect(await sha256(file)).equal('2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824');
      } finally {
        fs.rmSync(tempDir, { recursive: true, force: true });
      }
    });
  });
});
