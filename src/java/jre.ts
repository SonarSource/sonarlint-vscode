/* --------------------------------------------------------------------------------------------
 * SonarLint for VisualStudio Code
 * Copyright (C) SonarSource Sàrl
 * sonarlint@sonarsource.com
 * Licensed under the LGPLv3 License. See LICENSE.txt in the project root for license information.
 * ------------------------------------------------------------------------------------------ */

import * as followRedirects from 'follow-redirects';
import type { IncomingMessage } from 'node:http';
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { pipeline } from 'node:stream/promises';
import inly = require('inly');

const https = followRedirects.https;

const ADOPTIUM_API_ROOT = 'https://api.adoptium.net/v3';

export type Os = 'windows' | 'linux' | 'alpine-linux' | 'mac';
export type Architecture = 'x64' | 'aarch64';

export interface JrePlatform {
  os: Os;
  architecture: Architecture;
}

export interface JrePackage {
  name: string;
  link: string;
  checksum: string;
}

const OS_BY_PLATFORM: Record<string, Os> = {
  win32: 'windows',
  linux: 'linux',
  alpine: 'alpine-linux',
  darwin: 'mac'
};

const ARCHITECTURE_BY_NODE_ARCH: Record<string, Architecture> = {
  x64: 'x64',
  arm64: 'aarch64'
};

export function toJrePlatform(platform: string, nodeArch: string): JrePlatform | undefined {
  const os = OS_BY_PLATFORM[platform];
  const architecture = ARCHITECTURE_BY_NODE_ARCH[nodeArch];
  return os && architecture ? { os, architecture } : undefined;
}

export function buildAssetsUrl(version: number, platform: JrePlatform) {
  const params = new URLSearchParams({
    os: platform.os,
    architecture: platform.architecture,
    image_type: 'jre',
    vendor: 'eclipse'
  });
  return `${ADOPTIUM_API_ROOT}/assets/latest/${version}/hotspot?${params}`;
}

function get(url: string): Promise<IncomingMessage> {
  return new Promise((resolve, reject) => {
    https
      .get(url, response => {
        if (response.statusCode === 200) {
          resolve(response);
        } else {
          response.resume();
          reject(new Error(`Request to ${url} failed with HTTP status ${response.statusCode}`));
        }
      })
      .on('error', reject);
  });
}

async function readJson(response: IncomingMessage) {
  let body = '';
  response.setEncoding('utf8');
  for await (const chunk of response) {
    body += chunk;
  }
  return JSON.parse(body);
}

export async function findLatestJre(version: number, platform: JrePlatform): Promise<JrePackage> {
  const assets = await readJson(await get(buildAssetsUrl(version, platform)));
  const jrePackage = assets[0]?.binary?.package;
  if (!jrePackage?.link || !jrePackage?.checksum) {
    throw new Error(`No Java ${version} JRE is available for ${platform.os} ${platform.architecture}`);
  }
  return { name: path.basename(jrePackage.name), link: jrePackage.link, checksum: jrePackage.checksum };
}

export async function sha256(filePath: string): Promise<string> {
  const hash = crypto.createHash('sha256');
  await pipeline(fs.createReadStream(filePath), hash);
  return hash.digest('hex');
}

export async function download(jrePackage: JrePackage, destinationDir: string): Promise<string> {
  await fs.promises.mkdir(destinationDir, { recursive: true });
  const archivePath = path.join(destinationDir, jrePackage.name);
  await pipeline(await get(jrePackage.link), fs.createWriteStream(archivePath));
  const actualChecksum = await sha256(archivePath);
  if (actualChecksum !== jrePackage.checksum.toLowerCase()) {
    await fs.promises.rm(archivePath, { force: true });
    throw new Error(`Checksum mismatch for ${jrePackage.name}: expected ${jrePackage.checksum}, got ${actualChecksum}`);
  }
  return archivePath;
}

export async function unzip(archivePath: string, destinationDir: string, os: Os): Promise<string> {
  const jreDir = path.join(destinationDir, 'jre');
  await fs.promises.rm(jreDir, { recursive: true, force: true });
  await fs.promises.mkdir(jreDir, { recursive: true });
  await new Promise<void>((resolve, reject) => {
    const extract = inly(archivePath, jreDir);
    extract.on('error', reject);
    extract.on('end', () => resolve());
  });
  await fs.promises.rm(archivePath, { force: true });
  // Archive for MacOS contains a file named '._xxx' which interferes with detection of extracted directory
  const extractedDir = fs.readdirSync(jreDir, { withFileTypes: true }).find(d => d.isDirectory()).name;
  // Binary for MacOS has actual Java home inside '<archiveRootDir>/Contents/Home'
  const actualJavaHome = os === 'mac' ? path.join(extractedDir, 'Contents', 'Home') : extractedDir;
  return path.join(jreDir, actualJavaHome);
}
