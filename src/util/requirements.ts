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
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { Commands } from './commands';
import { logToSonarLintOutput } from './logging';

const REQUIRED_JAVA_VERSION = 21;

const isWindows = process.platform.startsWith('win');
const JAVA_FILENAME = `java${isWindows ? '.exe' : ''}`;
export const JAVA_HOME_SUBKEY = 'ls.javaHome';
export const JAVA_HOME_CONFIG = `sonarlint.${JAVA_HOME_SUBKEY}`;

export interface RequirementsData {
  javaHome: string;
  javaVersion: number;
}

export class RequirementsError extends Error {
  constructor(
    message: string,
    readonly label?: string,
    readonly command?: string,
    readonly commandParam?: string | vscode.Uri
  ) {
    super(message);
    this.name = 'RequirementsError';
  }
}

export interface JavaProbes {
  detectJavaHome(): Promise<string | undefined>;
  readJavaVersion(javaExec: string): Promise<number>;
}

const DEFAULT_JAVA_PROBES: JavaProbes = { detectJavaHome, readJavaVersion };

export async function resolveRequirements(
  context: vscode.ExtensionContext,
  probes: JavaProbes = DEFAULT_JAVA_PROBES
): Promise<RequirementsData> {
  let javaHome = readJavaConfig();
  if (javaHome) {
    javaHome = expandHomeDir(javaHome);
    const problem = findJavaHomeProblem(`'${JAVA_HOME_CONFIG}' variable defined in VS Code settings`, javaHome);
    if (problem) {
      logToSonarLintOutput(`${problem} Will try to use embedded JRE.`);
      javaHome = undefined;
    }
  }
  if (!javaHome) {
    javaHome = findEmbeddedJRE(context) ?? (await checkJavaRuntime(probes));
  }
  const javaVersion = await checkJavaVersion(javaHome, probes);
  return { javaHome, javaVersion };
}

function findJavaHomeProblem(source: string, javaHome: string): string | undefined {
  if (!fs.existsSync(javaHome)) {
    return `The ${source} points to a missing or inaccessible folder (${javaHome})`;
  }
  if (fs.existsSync(path.resolve(javaHome, 'bin', JAVA_FILENAME))) {
    return undefined;
  }
  if (fs.existsSync(path.resolve(javaHome, JAVA_FILENAME))) {
    return `'bin' should be removed from the ${source} (${javaHome})`;
  }
  return `The ${source} (${javaHome}) does not point to a JRE.`;
}

async function checkJavaRuntime(probes: JavaProbes): Promise<string> {
  const { source, fromSettings, javaHome } = tryExplicitConfiguration();
  if (javaHome) {
    const expandedJavaHome = expandHomeDir(javaHome);
    const problem = findJavaHomeProblem(source, expandedJavaHome);
    if (problem) {
      throw invalidJavaHome(problem, fromSettings);
    }
    return expandedJavaHome;
  }

  const detectedJavaHome = await probes.detectJavaHome();
  if (!detectedJavaHome) {
    throw jreDownloadError(
      `The Java Runtime Environment can not be located. Please install Java ${REQUIRED_JAVA_VERSION} or more recent, ` +
        `or configure its path with the ${JAVA_HOME_CONFIG} property.`
    );
  }
  return detectedJavaHome;
}

function detectJavaHome(): Promise<string | undefined> {
  return new Promise(resolve => {
    void findJavaHome((err, home) => resolve(err ? undefined : home));
  });
}

function tryExplicitConfiguration() {
  const configuredJavaHome = readJavaConfig();
  if (configuredJavaHome) {
    return {
      source: `'${JAVA_HOME_CONFIG}' variable defined in VS Code settings`,
      fromSettings: true,
      javaHome: configuredJavaHome.trim()
    };
  }
  const jdkHome = process.env['JDK_HOME'];
  if (jdkHome) {
    return { source: 'JDK_HOME environment variable', fromSettings: false, javaHome: jdkHome.trim() };
  }
  const javaHome = process.env['JAVA_HOME'];
  return { source: 'JAVA_HOME environment variable', fromSettings: false, javaHome: javaHome ? javaHome.trim() : null };
}

function readJavaConfig(): string {
  return vscode.workspace.getConfiguration().get<string>(JAVA_HOME_CONFIG, null);
}

async function checkJavaVersion(javaHome: string, probes: JavaProbes): Promise<number> {
  const javaVersion = await probes.readJavaVersion(path.join(javaHome, 'bin', JAVA_FILENAME));
  if (javaVersion < REQUIRED_JAVA_VERSION) {
    throw jreDownloadError(
      `Java ${REQUIRED_JAVA_VERSION} or more recent is required to run.
Please download and install a recent JRE.`
    );
  }
  return javaVersion;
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
  if (!fs.existsSync(expandedPath)) {
    return null;
  }
  const javaExec = path.join(expandedPath, 'bin', JAVA_FILENAME);
  if (!fs.existsSync(javaExec)) {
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

function jreDownloadError(message: string) {
  const jreUrl = `https://adoptium.net/temurin/releases/?version=${REQUIRED_JAVA_VERSION}&package=jre`;
  return new RequirementsError(
    message,
    'Get the Java Runtime Environment',
    Commands.OPEN_BROWSER,
    vscode.Uri.parse(jreUrl)
  );
}

function invalidJavaHome(message: string, fromSettings: boolean) {
  return fromSettings
    ? new RequirementsError(message, 'Open settings', Commands.OPEN_SETTINGS, JAVA_HOME_CONFIG)
    : new RequirementsError(message);
}

function findEmbeddedJRE(context: vscode.ExtensionContext): string | undefined {
  const jreHome = context.asAbsolutePath('jre');
  if (!fs.existsSync(jreHome) || !fs.statSync(jreHome).isDirectory()) {
    return undefined;
  }
  return fs
    .readdirSync(jreHome)
    .map(candidate => path.join(jreHome, candidate))
    .find(candidate => fs.existsSync(path.join(candidate, 'bin', JAVA_FILENAME)));
}
