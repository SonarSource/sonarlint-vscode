/* --------------------------------------------------------------------------------------------
 * SonarLint for VisualStudio Code
 * Copyright (C) SonarSource Sàrl
 * sonarlint@sonarsource.com
 * Licensed under the LGPLv3 License. See LICENSE.txt in the project root for license information.
 * ------------------------------------------------------------------------------------------ */

// Highly inspired from https://github.com/redhat-developer/vscode-java/blob/1f6783957c699e261a33d05702f2da356017458d/src/requirements.ts
'use strict';

import * as cp from 'node:child_process';
import expandHomeDir = require('expand-home-dir');
import findJavaHome = require('find-java-home');
import * as fse from 'fs-extra';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { Commands } from './commands';
import * as jre from '../java/jre';
import { logToSonarLintOutput } from './logging';
import { getPlatform } from './platform';
import * as util from './util';

const REQUIRED_JAVA_VERSION = 21;
const JRE_DOWNLOAD_URL = `https://adoptium.net/temurin/releases/?version=${REQUIRED_JAVA_VERSION}&package=jre`;

const isWindows = process.platform.startsWith('win');
const JAVA_FILENAME = `java${isWindows ? '.exe' : ''}`;
export const JAVA_HOME_SUBKEY = 'ls.javaHome';
export const JAVA_HOME_CONFIG = `sonarlint.${JAVA_HOME_SUBKEY}`;

export interface RequirementsData {
  javaHome: string;
  javaVersion: number;
}

interface ErrorData {
  message: string;
  label: string;
  command: string;
  commandParam: string | vscode.Uri;
}

export async function resolveRequirements(context: vscode.ExtensionContext): Promise<RequirementsData> {
  let javaHome = readJavaConfig();
  let tryResolveJre = false;
  if (javaHome) {
    const source = `'${JAVA_HOME_CONFIG}' variable defined in VS Code settings`;
    javaHome = expandHomeDir(javaHome);
    if (!fse.existsSync(javaHome)) {
      logToSonarLintOutput(`The ${source} points to a missing or inaccessible folder (${javaHome})`);
    } else if (!fse.existsSync(path.resolve(javaHome, 'bin', JAVA_FILENAME))) {
      let msg: string;
      if (fse.existsSync(path.resolve(javaHome, JAVA_FILENAME))) {
        msg = `'bin' should be removed from the ${source} (${javaHome})`;
      } else {
        msg = `The ${source} (${javaHome}) does not point to a JRE. Will try to use embedded JRE.`;
      }
      logToSonarLintOutput(msg);
      tryResolveJre = true;
    }
  }
  if (!javaHome || tryResolveJre) {
    const jreDir = path.join(context.extensionPath, 'jre');
    if (fse.existsSync(jreDir) && fse.statSync(jreDir).isDirectory()) {
      const dirs = fse.readdirSync(jreDir);
      const javaDir = dirs[0];
      javaHome = path.join(jreDir, javaDir);
    } else {
      javaHome = await checkJavaRuntime();
    }
  }
  const javaVersion = await checkJavaVersion(javaHome);
  return { javaHome, javaVersion };
}

function checkJavaRuntime(): Promise<string> {
  return new Promise((resolve, reject) => {
    let { source, javaHome } = tryExplicitConfiguration();
    if (javaHome) {
      javaHome = expandHomeDir(javaHome);
      if (!fse.existsSync(javaHome)) {
        invalidJavaHome(reject, `The ${source} points to a missing or inaccessible folder (${javaHome})`);
      } else if (!fse.existsSync(path.resolve(javaHome, 'bin', JAVA_FILENAME))) {
        let msg: string;
        if (fse.existsSync(path.resolve(javaHome, JAVA_FILENAME))) {
          msg = `'bin' should be removed from the ${source} (${javaHome})`;
        } else {
          msg = `The ${source} (${javaHome}) does not point to a JRE.`;
        }
        invalidJavaHome(reject, msg);
      }
      resolve(javaHome);
    }

    // No settings let's try to detect
    void findJavaHome((err, home) => {
      if (err || !home) {
        // No Java detected, last resort is to ask for permission to download and manage our own
        suggestManagedJre(reject);
      } else {
        resolve(home);
      }
    });
  });
}

function tryExplicitConfiguration() {
  let source: string;
  let javaHome: string = readJavaConfig();
  if (javaHome) {
    source = `'${JAVA_HOME_CONFIG}' variable defined in VS Code settings`;
  } else {
    javaHome = process.env['JDK_HOME'];
    if (javaHome) {
      source = 'JDK_HOME environment variable';
    } else {
      javaHome = process.env['JAVA_HOME'];
      source = 'JAVA_HOME environment variable';
    }
  }
  return { source, javaHome: javaHome ? javaHome.trim() : null };
}

function readJavaConfig(): string {
  return vscode.workspace.getConfiguration().get<string>(JAVA_HOME_CONFIG, null);
}

function checkJavaVersion(javaHome: string): Promise<number> {
  const javaExec = path.join(javaHome, 'bin', JAVA_FILENAME);
  return readJavaVersion(javaExec).then(javaVersion => {
    if (javaVersion < REQUIRED_JAVA_VERSION) {
      return new Promise<number>((_, reject) =>
        openJREDownload(
          reject,
          `Java ${REQUIRED_JAVA_VERSION} or more recent is required to run.
Please download and install a recent JRE.`
        )
      );
    }
    return javaVersion;
  });
}

export function parseMajorVersion(content: string): number {
  let regexp = /version "(.*)"/g;
  let match = regexp.exec(content);
  if (!match) {
    return 0;
  }
  let version = match[1];
  //Ignore "1." prefix for legacy Java versions
  const legacyPrefix = '1.';
  if (version.startsWith(legacyPrefix)) {
    version = version.substring(legacyPrefix.length);
  }
  //look into the interesting bits now
  regexp = /\d+/g;
  match = regexp.exec(version);
  let javaVersion = 0;
  if (match) {
    javaVersion = Number.parseInt(match[0]);
  }
  return javaVersion;
}

function readJavaVersion(javaExec: string): Promise<number> {
  return new Promise(resolve => {
    cp.execFile(javaExec, ['-version'], {}, (_error, _stdout, stderr) => {
      resolve(parseMajorVersion(stderr));
    });
  });
}

export async function validateJavaHome(javaHome: string): Promise<string | null> {
  const expandedPath = expandHomeDir(javaHome);
  if (!fse.existsSync(expandedPath)) {
    return null;
  }
  const javaExec = path.join(expandedPath, 'bin', JAVA_FILENAME);
  if (!fse.existsSync(javaExec)) {
    return null;
  }
  const javaVersion = await readJavaVersion(javaExec);
  if (javaVersion > 0 && javaVersion < REQUIRED_JAVA_VERSION) {
    return (
      `Java ${REQUIRED_JAVA_VERSION} or more recent is required to run the SonarQube for VS Code Language Server, ` +
      `but the configured JRE is Java ${javaVersion}. ` +
      `Please update the \`${JAVA_HOME_CONFIG}\` setting to point to a JRE ${REQUIRED_JAVA_VERSION} or more recent.`
    );
  }
  return null;
}

function suggestManagedJre(reject) {
  reject({
    message: `The Java Runtime Environment can not be located. Please install a JRE, or configure its path with the
      ${JAVA_HOME_CONFIG} property. You can also let SonarQube for VS Code download the JRE from Eclipse Adoptium. This JRE will be
      used only by SonarQube for VS Code.`,
    label: 'Let SonarQube for VS Code download the JRE',
    command: Commands.INSTALL_MANAGED_JRE
  });
}

function openJREDownload(reject, cause) {
  reject({
    message: cause,
    label: 'Get the Java Runtime Environment',
    command: Commands.OPEN_BROWSER,
    commandParam: vscode.Uri.parse(JRE_DOWNLOAD_URL)
  });
}

function invalidJavaHome(reject, cause: string) {
  if (cause.indexOf(JAVA_HOME_CONFIG) > -1) {
    reject({
      message: cause,
      label: 'Open settings',
      command: Commands.OPEN_SETTINGS,
      commandParam: JAVA_HOME_CONFIG
    });
  } else {
    reject({
      message: cause
    });
  }
}

async function findEmbeddedJRE(context: vscode.ExtensionContext): Promise<string | undefined> {
  const jreHome = context.asAbsolutePath('jre');
  if (fse.existsSync(jreHome) && fse.statSync(jreHome).isDirectory()) {
    const candidates = fse.readdirSync(jreHome);
    for (const candidate of candidates) {
      if (fse.existsSync(path.join(jreHome, candidate, 'bin', JAVA_FILENAME))) {
        return path.join(jreHome, candidate);
      }
    }
  }
  return undefined;
}

export function installManagedJre() {
  return vscode.window.withProgress(
    { location: vscode.ProgressLocation.Notification, title: 'SonarQube for VS Code JRE Install' },
    async progress => {
      try {
        const platform = jre.toJrePlatform(getPlatform(), process.arch);
        if (!platform) {
          throw new Error(`No JRE download is available for ${process.platform} ${process.arch}`);
        }
        progress.report({ message: 'Downloading' });
        const jrePackage = await jre.findLatestJre(REQUIRED_JAVA_VERSION, platform);
        const destinationDir = path.join(util.extensionPath, '..', 'sonarsource.sonarlint_managed-jre');
        const archivePath = await jre.download(jrePackage, destinationDir);
        progress.report({ message: 'Uncompressing' });
        const javaHome = await jre.unzip(archivePath, destinationDir, platform.os);
        progress.report({ message: 'Done' });
        await vscode.workspace.getConfiguration('sonarlint.ls').update('javaHome', javaHome, vscode.ConfigurationTarget.Global);
      } catch (error) {
        logToSonarLintOutput(`Failed to install the JRE: ${error.message}`);
        const getJre = 'Get the Java Runtime Environment';
        const action = await vscode.window.showErrorMessage(`Failed to install the JRE: ${error.message}`, getJre);
        if (action === getJre) {
          await vscode.commands.executeCommand(Commands.OPEN_BROWSER, vscode.Uri.parse(JRE_DOWNLOAD_URL));
        }
      }
    }
  );
}
