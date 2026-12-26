Development notes
=================

Notes for developers of this extension.

Working on this package
-----------------------

### General tips

Install dependencies:

    npm install

Download resources (language server and analyzers):

    node build-sonarlint/prepare.mjs

Press `F5` to launch a new VSCode instance with the extension installed.

Open **Problems** panel with `control shift m` (or search for "Problems" with `F1`).

### End-to-end tests

`tests/e2e` installs the packaged VSIX in VS Code and drives the extension from there. Its connected mode suite
runs against SonarQube Cloud staging: it declares a connection, binds a folder and checks that the issues of the
bound quality profile are raised. It needs a token of the `sonarlint-it` organization, allowed to manage projects
and quality profiles:

    SONARCLOUD_IT_TOKEN=<token> ./run-e2e.sh

Packaging, publishing
---------------------

Verify `package.json` content, especially version.

Verify the package versions to download in `build-sonarlint/prepare.mjs`.

TODO

Useful links
------------

- https://code.visualstudio.com/docs/extensions/overview
- https://code.visualstudio.com/docs/extensions/developing-extensions
