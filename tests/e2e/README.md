# Running tests locally

The connected mode suite runs against SonarQube Cloud staging: set `SONARCLOUD_IT_TOKEN` to a token of the
`sonarlint-it` organization, allowed to manage projects and quality profiles.

To run the E2E tests on a development box, run from the root folder:

> npm i  
> npm run package  
> cd tests/e2e  
> npm i  
> npm test  

Or just run `run-e2e.sh` script from root folder. It will execute all commands above.
> ./run-e2e.sh
