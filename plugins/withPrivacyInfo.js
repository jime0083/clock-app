const { withXcodeProject, IOSConfig } = require('@expo/config-plugins');
const fs = require('fs');
const path = require('path');

/**
 * Config plugin to add the app target's Privacy Manifest (PrivacyInfo.xcprivacy)
 * so it survives `expo prebuild --clean` (progress 29-1/29-2, problem.txt Problem 57 #3).
 *
 * The source of truth for the manifest contents lives in assets/ios/PrivacyInfo.xcprivacy
 * (copied from the hand-maintained ios/app/PrivacyInfo.xcprivacy).
 */
function withPrivacyInfo(config) {
  return withXcodeProject(config, async config => {
    const projectRoot = config.modRequest.projectRoot;
    const platformProjectRoot = config.modRequest.platformProjectRoot;

    const fileName = 'PrivacyInfo.xcprivacy';
    const groupName = 'app';
    const sourcePath = path.join(projectRoot, 'assets', 'ios', fileName);
    const destPath = path.join(platformProjectRoot, groupName, fileName);

    if (!fs.existsSync(sourcePath)) {
      console.warn(`[withPrivacyInfo] Warning: ${sourcePath} not found`);
      return config;
    }

    const destDir = path.dirname(destPath);
    if (!fs.existsSync(destDir)) {
      fs.mkdirSync(destDir, { recursive: true });
    }
    fs.copyFileSync(sourcePath, destPath);
    console.warn(`[withPrivacyInfo] Copied ${fileName} to ${destPath}`);

    try {
      const filePath = `${groupName}/${fileName}`;
      if (!config.modResults.hasFile(filePath)) {
        // Use the same group-aware helper Expo itself uses when it adds
        // PrivacyInfo.xcprivacy via `ios.privacyManifests`
        // (@expo/config-plugins ios/PrivacyInfo.js) instead of
        // `addResourceFile`, which assumes a PBXGroup named "Resources"
        // exists (see plugins/withAlarmSound.js / Problem 58).
        config.modResults = IOSConfig.XcodeUtils.addResourceFileToGroup({
          filepath: filePath,
          groupName,
          project: config.modResults,
          isBuildFile: true,
          verbose: true,
        });
        console.warn(`[withPrivacyInfo] Added ${fileName} to Xcode project`);
      } else {
        console.warn(`[withPrivacyInfo] ${fileName} already in Xcode project`);
      }
    } catch (error) {
      console.error(
        `[withPrivacyInfo] ERROR: Failed to add ${fileName} to the Xcode project:`,
        error.message
      );
    }

    return config;
  });
}

module.exports = withPrivacyInfo;
