/* --------------------------------------------------------------------------------------------
 * SonarLint for VisualStudio Code
 * Copyright (C) SonarSource Sàrl
 * sonarlint@sonarsource.com
 * Licensed under the LGPLv3 License. See LICENSE.txt in the project root for license information.
 * ------------------------------------------------------------------------------------------ */

/** Arranges the server side of the tests, through the SonarQube Cloud staging web API. */

const SERVER_URL = 'https://sc-staging.io';
export const ORGANIZATION_KEY = 'sonarlint-it';
const LANGUAGE = 'py';

export async function createProject(token: string, projectKey: string) {
  await post(token, 'api/projects/create', new URLSearchParams({ name: projectKey, project: projectKey }));
}

/** Creates a quality profile whose only active rule is python:LineLength, and assigns it to the project. */
export async function assignLineLengthProfile(
  token: string,
  projectKey: string,
  profileName: string,
  maximumLineLength: number
) {
  const backup = `<?xml version="1.0" encoding="UTF-8"?>
<profile>
  <name>${profileName}</name>
  <language>${LANGUAGE}</language>
  <rules>
    <rule>
      <repositoryKey>python</repositoryKey>
      <key>LineLength</key>
      <priority>MAJOR</priority>
      <parameters>
        <parameter>
          <key>maximumLineLength</key>
          <value>${maximumLineLength}</value>
        </parameter>
      </parameters>
    </rule>
  </rules>
</profile>`;
  const form = new FormData();
  form.append('backup', new Blob([backup], { type: 'application/xml' }), 'profile.xml');
  const response = await post(token, 'api/qualityprofiles/restore', form);
  // The restore succeeds even when it cannot activate a rule, for instance because its key does not exist
  const { ruleSuccesses, ruleFailures } = (await response.json()) as { ruleSuccesses: number; ruleFailures: number };
  if (ruleSuccesses !== 1 || ruleFailures !== 0) {
    throw new Error(`Expected one activated rule, got ${ruleSuccesses} successes and ${ruleFailures} failures`);
  }
  await post(
    token,
    'api/qualityprofiles/add_project',
    new URLSearchParams({ language: LANGUAGE, project: projectKey, qualityProfile: profileName })
  );
}

export async function deleteProject(token: string, projectKey: string) {
  await post(token, 'api/projects/delete', new URLSearchParams({ project: projectKey }));
}

export async function deleteProfile(token: string, profileName: string) {
  await post(
    token,
    'api/qualityprofiles/delete',
    new URLSearchParams({ language: LANGUAGE, qualityProfile: profileName })
  );
}

async function post(token: string, path: string, body: URLSearchParams | FormData) {
  body.append('organization', ORGANIZATION_KEY);
  const response = await fetch(`${SERVER_URL}/${path}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body
  });
  if (!response.ok) {
    throw new Error(`POST ${path} failed with status ${response.status}: ${await response.text()}`);
  }
  return response;
}
