const { withXcodeProject, IOSConfig } = require('@expo/config-plugins');
const fs = require('fs');
const path = require('path');

/**
 * Config plugin to add custom alarm sound to iOS bundle
 * This enables the app to use a custom sound for push notifications
 */
function withAlarmSound(config) {
  return withXcodeProject(config, async config => {
    const projectRoot = config.modRequest.projectRoot;
    const platformProjectRoot = config.modRequest.platformProjectRoot;

    // Source and destination paths
    const soundFileName = 'alarm.caf';
    const groupName = 'app';
    const sourcePath = path.join(projectRoot, 'assets', 'sounds', soundFileName);
    const destPath = path.join(platformProjectRoot, groupName, soundFileName);

    // Check if source file exists
    if (!fs.existsSync(sourcePath)) {
      console.warn(`[withAlarmSound] Warning: ${sourcePath} not found`);
      return config;
    }

    // Copy the file to the app directory
    const destDir = path.dirname(destPath);
    if (!fs.existsSync(destDir)) {
      fs.mkdirSync(destDir, { recursive: true });
    }
    fs.copyFileSync(sourcePath, destPath);
    console.log(`[withAlarmSound] Copied ${soundFileName} to ${destPath}`);

    // Add file to project resources
    //
    // Problem 58: `xcodeProject.addResourceFile(path, opt)` without a `group`
    // argument falls back to `correctForResourcesPath()`, which assumes a
    // PBXGroup literally named "Resources" exists
    // (node_modules/xcode/lib/pbxProject.js `correctForPath`). Expo-generated
    // projects only have a group named after the project (here "app"), so
    // `project.pbxGroupByName('Resources')` returns null and `.path` throws
    // "Cannot read properties of null (reading 'path')". The file gets
    // copied to disk but never gets a PBXBuildFile/PBXResourcesBuildPhase
    // reference, so it's silently missing from the bundle (same symptom as
    // Problem 42). Use the same group-aware helper Expo itself uses to add
    // PrivacyInfo.xcprivacy (@expo/config-plugins ios/PrivacyInfo.js), which
    // looks up the group by name instead of assuming "Resources" exists.
    try {
      const filePath = `${groupName}/${soundFileName}`;
      if (!config.modResults.hasFile(filePath)) {
        config.modResults = IOSConfig.XcodeUtils.addResourceFileToGroup({
          filepath: filePath,
          groupName,
          project: config.modResults,
          isBuildFile: true,
          verbose: true,
        });
        console.log(`[withAlarmSound] Added ${soundFileName} to Xcode project`);
      } else {
        console.log(`[withAlarmSound] ${soundFileName} already in Xcode project`);
      }
    } catch (error) {
      // Problem 42: if this fails the notification sound is silently missing
      // from the bundle — surface it loudly so a prebuild doesn't hide it
      console.error(
        `[withAlarmSound] ERROR: Failed to add ${soundFileName} to the Xcode project. ` +
          `Background alarm notifications will be SILENT until ${soundFileName} is added ` +
          `to the app target's Resources (see problem.txt Problem 42):`,
        error.message
      );
    }

    return config;
  });
}

module.exports = withAlarmSound;
