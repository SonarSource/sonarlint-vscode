/* --------------------------------------------------------------------------------------------
 * SonarLint for VisualStudio Code
 * Copyright (C) SonarSource Sàrl
 * sonarlint@sonarsource.com
 * Licensed under the LGPLv3 License. See LICENSE.txt in the project root for license information.
 * ------------------------------------------------------------------------------------------ */
import * as assert from 'assert';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import * as sinon from 'sinon';
import * as vscode from 'vscode';
import { Commands } from '../../src/util/commands';
import { JavaProbes, parseMajorVersion, RequirementsError, resolveRequirements } from '../../src/util/requirements';

const TEMURIN_21_JRE_URL = 'https://adoptium.net/temurin/releases/?version=21&package=jre';
const JAVA_FILENAME = process.platform.startsWith('win') ? 'java.exe' : 'java';

suite('requirements', () => {
  test('should parse Java version', function() {
    //Test boundaries
    assert.strictEqual(parseMajorVersion(null), 0);
    assert.strictEqual(parseMajorVersion(''), 0);
    assert.strictEqual(parseMajorVersion('foo'), 0);
    assert.strictEqual(parseMajorVersion('version'), 0);
    assert.strictEqual(parseMajorVersion('version ""'), 0);
    assert.strictEqual(parseMajorVersion('version "NaN"'), 0);

    //Test the real stuff
    assert.strictEqual(parseMajorVersion('version "1.7"'), 7);
    assert.strictEqual(parseMajorVersion('version "1.8.0_151"'), 8);
    assert.strictEqual(parseMajorVersion('version "9"'), 9);
    assert.strictEqual(parseMajorVersion('version "9.0.1"'), 9);
    assert.strictEqual(parseMajorVersion('version "10-ea"'), 10);
  });

  suite('resolveRequirements', () => {
    let tempDir: string;
    let context: vscode.ExtensionContext;
    let savedEnv: NodeJS.ProcessEnv;

    setup(() => {
      tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'requirements-test-'));
      context = { asAbsolutePath: (relativePath: string) => path.join(tempDir, relativePath) } as vscode.ExtensionContext;
      savedEnv = { ...process.env };
      delete process.env['JDK_HOME'];
      delete process.env['JAVA_HOME'];
      sinon.stub(vscode.workspace, 'getConfiguration').returns({
        get: sinon.stub().returns(null)
      } as unknown as vscode.WorkspaceConfiguration);
    });

    teardown(() => {
      sinon.restore();
      process.env = savedEnv;
      fs.rmSync(tempDir, { recursive: true, force: true });
    });

    function createJavaHome() {
      const javaHome = path.join(tempDir, 'detected-jdk');
      fs.mkdirSync(path.join(javaHome, 'bin'), { recursive: true });
      fs.writeFileSync(path.join(javaHome, 'bin', JAVA_FILENAME), '');
      return javaHome;
    }

    async function assertRejectsWithJreDownload(probes: JavaProbes) {
      await assert.rejects(resolveRequirements(context, probes), (error: RequirementsError) => {
        assert.ok(error instanceof RequirementsError);
        assert.strictEqual(error.label, 'Get the Java Runtime Environment');
        assert.strictEqual(error.command, Commands.OPEN_BROWSER);
        assert.strictEqual(error.commandParam.toString(true), TEMURIN_21_JRE_URL);
        return true;
      });
    }

    test('should offer Temurin 21 download when no Java is found', async () => {
      await assertRejectsWithJreDownload({
        detectJavaHome: async () => undefined,
        readJavaVersion: async () => 21
      });
    });

    test('should offer Temurin 21 download when detected Java is older than 21', async () => {
      const javaHome = createJavaHome();
      await assertRejectsWithJreDownload({
        detectJavaHome: async () => javaHome,
        readJavaVersion: async () => 17
      });
    });

    test('should resolve detected Java 21', async () => {
      const javaHome = createJavaHome();
      const requirements = await resolveRequirements(context, {
        detectJavaHome: async () => javaHome,
        readJavaVersion: async () => 21
      });
      assert.deepStrictEqual(requirements, { javaHome, javaVersion: 21 });
    });
  });
});
