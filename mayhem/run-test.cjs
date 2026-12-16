// Loads one upstream tape-six test file (tests/test-*.mjs or .cjs) in the embedded-Node runner:
//   mayhem/build/re2-node mayhem/run-test.cjs tests/test-exec.mjs
// tape-six runs the file's tests itself when it is loaded directly (as `node tests/test-x.mjs`
// would); mayhem/test.sh sets TAPE6_JSONL so each test reports a parseable `end` event.
'use strict';
const path = require('path');
const {pathToFileURL} = require('url');
const file = process.argv[2];
if (!file) {
  console.error('usage: re2-node mayhem/run-test.cjs <test file>');
  process.exit(2);
}
import(pathToFileURL(path.resolve(file)).href).catch(e => {
  console.error('run-test: failed to load ' + file + ':', e);
  process.exitCode = 1;
});
