/* --------------------------------------------------------------------------------------------
 * SonarLint for VisualStudio Code
 * Copyright (C) SonarSource Sàrl
 * sonarlint@sonarsource.com
 * Licensed under the LGPLv3 License. See LICENSE.txt in the project root for license information.
 * ------------------------------------------------------------------------------------------ */

import * as fs from 'node:fs';
import * as path from 'node:path';

const MAX_LOG_FILES = 4;
const MAX_TAIL_BYTES = 32 * 1024;

interface LogFile {
  file: string;
  modifiedMillis: number;
  isJdtLsLog: boolean;
}

function classifyLog(file: string): { isJdtLsLog: boolean } | undefined {
  const normalized = file.split(path.sep).join('/');
  const basename = path.basename(normalized);
  // Logs of the Java extension (client log, which is date-suffixed by its log rotation, and Java LS log), kept in the
  // storage of the Java extension
  const isJdtLsLog = normalized.includes('/redhat.java/') && (basename.endsWith('.log') || /^client\.log\./.test(basename));
  // Output channel of the Java extension, kept in the VS Code logs folder
  const isJavaOutputChannelLog = normalized.endsWith('.log') && normalized.includes('/logs/') && /java/i.test(basename);
  return isJdtLsLog || isJavaOutputChannelLog ? { isJdtLsLog } : undefined;
}

function listFiles(dir: string, found: LogFile[]) {
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      listFiles(fullPath, found);
    } else {
      const log = classifyLog(fullPath);
      if (!log) {
        continue;
      }
      try {
        found.push({ file: fullPath, modifiedMillis: fs.statSync(fullPath).mtimeMs, isJdtLsLog: log.isJdtLsLog });
      } catch {
        // file vanished, ignore
      }
    }
  }
}

function readTail(file: string) {
  const size = fs.statSync(file).size;
  const length = Math.min(size, MAX_TAIL_BYTES);
  const buffer = Buffer.alloc(length);
  const fd = fs.openSync(file, 'r');
  try {
    fs.readSync(fd, buffer, 0, length, size - length);
  } finally {
    fs.closeSync(fd);
  }
  return buffer.toString('utf-8');
}

/**
 * Collect the end of the most recently written Java language server logs under the given VS Code user data folder.
 * Never throws, as it only helps diagnose failures.
 */
export function collectJavaLanguageServerLogs(userDataDir: string): string {
  try {
    const found: LogFile[] = [];
    listFiles(userDataDir, found);
    if (found.length === 0) {
      return `No Java language server log found under ${userDataDir}`;
    }
    return found
      // Many Java-related output channels exist, so the Java LS logs go first to not be crowded out by them
      .sort((a, b) => Number(b.isJdtLsLog) - Number(a.isJdtLsLog) || b.modifiedMillis - a.modifiedMillis)
      .slice(0, MAX_LOG_FILES)
      .map(({ file }) => `===== ${file} (last ${MAX_TAIL_BYTES} bytes) =====\n${readTail(file)}`)
      .join('\n');
  } catch (e) {
    return `Could not read Java language server logs under ${userDataDir}: ${e}`;
  }
}
