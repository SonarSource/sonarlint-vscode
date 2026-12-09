/* --------------------------------------------------------------------------------------------
 * SonarLint for VisualStudio Code
 * Copyright (C) SonarSource Sàrl
 * sonarlint@sonarsource.com
 * Licensed under the LGPLv3 License. See LICENSE.txt in the project root for license information.
 * ------------------------------------------------------------------------------------------ */

import * as fs from 'fs';

export function getPlatform(): string {
  const platform = process.platform;
  if (platform === 'linux' && isAlpineLinux()) {
    return 'alpine';
  }
  return platform;
}

// inspired from https://github.com/microsoft/vscode/blob/4e69b30b4c6618e99ffc831bb9441c3e65c6596e/
// src/vs/platform/extensionManagement/common/extensionManagementUtil.ts#L180
function isAlpineLinux(): boolean {
  let fileContent: string | undefined;
  try {
    fileContent = fs.readFileSync('/etc/os-release', 'utf-8');
  } catch (error1) {
    try {
      fileContent = fs.readFileSync('/usr/lib/os-release', 'utf-8');
    } catch (error2) {
      return false;
    }
  }
  return !!fileContent && (fileContent.match(/^ID=([^\u001b\r\n]*)/m) || [])[1] === 'alpine';
}
