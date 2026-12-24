npm i
npm run package

# Resolve Maven dependencies for Java samples before running E2E tests
cd tests/e2e/samples/sample-java-maven-multi-module
mvn dependency:resolve -q
cd ../../../..

cd tests/e2e
npm i
npm test
