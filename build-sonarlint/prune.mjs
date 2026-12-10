/* --------------------------------------------------------------------------------------------
 * SonarLint for VisualStudio Code
 * Copyright (C) SonarSource Sàrl
 * sonarlint@sonarsource.com
 * Licensed under the LGPLv3 License. See LICENSE.txt in the project root for license information.
 * ------------------------------------------------------------------------------------------ */
'use strict';
import { existsSync, readdirSync, rmSync } from 'node:fs';
import { join, normalize } from 'node:path';

/**
 * Removes what a previous build may have left in the workspace (or restored from a CI cache) and that
 * is not declared in `jarDependencies` anymore, so that it cannot end up in the package.
 */
export function pruneStaleFiles(jarDependencies, analyzersDir = 'analyzers', eslintBridgeDir = 'eslint-bridge') {
  const declared = new Set(jarDependencies.map(dep => normalize(dep.output)));
  if (existsSync(analyzersDir)) {
    for (const entry of readdirSync(analyzersDir)) {
      const path = join(analyzersDir, entry);
      if (!declared.has(normalize(path))) {
        console.info(`Removing ${path}, it is not declared in jarDependencies`);
        rmSync(path, { recursive: true, force: true });
      }
    }
  }
  if (existsSync(eslintBridgeDir)) {
    console.info(`Removing ${eslintBridgeDir}, it is not bundled anymore`);
    rmSync(eslintBridgeDir, { recursive: true, force: true });
  }
}
