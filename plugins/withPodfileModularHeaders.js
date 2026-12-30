const { withDangerousMod } = require('@expo/config-plugins');
const fs = require('fs');
const path = require('path');

const MARKER = 'use_modular_headers!';
const INSERTED_BLOCK = `# Required for Firebase with Swift\n${MARKER}\n`;
const ANCHOR = 'prepare_react_native_project!';

/**
 * Config plugin to re-add `use_modular_headers!` to the Podfile after
 * `expo prebuild --clean` regenerates it (progress 29-1/29-2, problem.txt
 * Problem 57 #4). Firebase's Swift pods need modular headers; without this
 * line `pod install` fails or Firebase modules fail to import.
 */
function withPodfileModularHeaders(config) {
  return withDangerousMod(config, [
    'ios',
    async config => {
      const podfilePath = path.join(config.modRequest.platformProjectRoot, 'Podfile');
      const contents = fs.readFileSync(podfilePath, 'utf-8');

      if (contents.includes(MARKER)) {
        return config;
      }

      const anchorIndex = contents.indexOf(ANCHOR);
      if (anchorIndex === -1) {
        console.warn(
          `[withPodfileModularHeaders] Warning: could not find "${ANCHOR}" in Podfile, ` +
            `"${MARKER}" was not inserted`
        );
        return config;
      }

      const anchorLineEnd = contents.indexOf('\n', anchorIndex);
      const insertAt = anchorLineEnd === -1 ? contents.length : anchorLineEnd + 1;
      const updatedContents =
        contents.slice(0, insertAt) + `\n${INSERTED_BLOCK}` + contents.slice(insertAt);

      fs.writeFileSync(podfilePath, updatedContents);
      console.warn(`[withPodfileModularHeaders] Added "${MARKER}" to Podfile`);

      return config;
    },
  ]);
}

module.exports = withPodfileModularHeaders;
