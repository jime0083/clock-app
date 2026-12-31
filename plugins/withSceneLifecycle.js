const {
  withInfoPlist,
  withXcodeProject,
  withAppDelegate,
  IOSConfig,
} = require('@expo/config-plugins');
const fs = require('fs');
const path = require('path');

/**
 * Config plugin for the UIKit scene lifecycle (problem.txt Problem 64).
 *
 * Apps built with the iOS 27 SDK (Xcode 27+) fail to launch with "UIScene
 * life cycle is required for apps built with this SDK." unless they declare
 * UIApplicationSceneManifest in Info.plist and provide a UIWindowSceneDelegate.
 * Expo SDK 55's template predates scene support (only added to
 * expo-build-properties in 57.0.23+, which needs React Native 0.86), so this
 * plugin adds it by hand and keeps it working across `expo prebuild --clean`:
 *  1. Info.plist: UIApplicationSceneManifest pointing at SceneDelegate
 *  2. Copies assets/ios/SceneDelegate.swift into ios/app/ and registers it
 *     in the Xcode project's Compile Sources (not Resources - see Problem 58)
 *  3. Removes the window/startReactNative calls from
 *     AppDelegate.didFinishLaunchingWithOptions, since SceneDelegate now
 *     owns the window and starts React Native once the scene connects
 */
function withSceneLifecycle(config) {
  config = withSceneManifest(config);
  config = withSceneDelegateFile(config);
  config = withAppDelegateSceneLifecycle(config);
  return config;
}

function withSceneManifest(config) {
  return withInfoPlist(config, config => {
    config.modResults.UIApplicationSceneManifest = {
      UIApplicationSupportsMultipleScenes: false,
      UISceneConfigurations: {
        UIWindowSceneSessionRoleApplication: [
          {
            UISceneConfigurationName: 'Default Configuration',
            UISceneDelegateClassName: '$(PRODUCT_MODULE_NAME).SceneDelegate',
          },
        ],
      },
    };
    return config;
  });
}

function withSceneDelegateFile(config) {
  return withXcodeProject(config, config => {
    const projectRoot = config.modRequest.projectRoot;
    const platformProjectRoot = config.modRequest.platformProjectRoot;

    const fileName = 'SceneDelegate.swift';
    const groupName = 'app';
    const sourcePath = path.join(projectRoot, 'assets', 'ios', fileName);
    const destPath = path.join(platformProjectRoot, groupName, fileName);

    if (!fs.existsSync(sourcePath)) {
      throw new Error(`[withSceneLifecycle] ERROR: ${sourcePath} not found`);
    }

    const destDir = path.dirname(destPath);
    if (!fs.existsSync(destDir)) {
      fs.mkdirSync(destDir, { recursive: true });
    }
    fs.copyFileSync(sourcePath, destPath);
    console.warn(`[withSceneLifecycle] Copied ${fileName} to ${destPath}`);

    try {
      const filePath = `${groupName}/${fileName}`;
      if (!config.modResults.hasFile(filePath)) {
        // Problem 58: `addResourceFileToGroup` puts the file in the
        // PBXResourcesBuildPhase only - it gets copied into the bundle but
        // never compiled. A Swift class added this way can't be
        // instantiated ("could not load class app.SceneDelegate"), which
        // shows as a black screen since UIKit can't resolve
        // UISceneDelegateClassName. Use `addBuildSourceFileToGroup`, which
        // adds it to PBXSourcesBuildPhase like a normal .swift source file.
        config.modResults = IOSConfig.XcodeUtils.addBuildSourceFileToGroup({
          filepath: filePath,
          groupName,
          project: config.modResults,
          verbose: true,
        });
        console.warn(`[withSceneLifecycle] Added ${fileName} to Xcode project`);
      } else {
        console.warn(`[withSceneLifecycle] ${fileName} already in Xcode project`);
      }
    } catch (error) {
      // If this silently failed, SceneDelegate would be unreachable and the
      // app would show a black screen on iOS 27 SDK builds - surface loudly.
      console.error(
        `[withSceneLifecycle] ERROR: Failed to add ${fileName} to the Xcode project. ` +
          'The app will fail to launch on devices/SDKs that require the UIKit scene ' +
          'lifecycle (see problem.txt Problem 64):',
        error.message
      );
      throw error;
    }

    return config;
  });
}

const WINDOW_LINE = '    window = UIWindow(frame: UIScreen.main.bounds)\n';
const START_REACT_NATIVE_BLOCK =
  '    factory.startReactNative(\n' +
  '      withModuleName: "main",\n' +
  '      in: window,\n' +
  '      launchOptions: launchOptions)\n';

function withAppDelegateSceneLifecycle(config) {
  return withAppDelegate(config, config => {
    let contents = config.modResults.contents;

    const hasWindowLine = contents.includes(WINDOW_LINE);
    const hasStartReactNative = contents.includes(START_REACT_NATIVE_BLOCK);

    if (!hasWindowLine && !hasStartReactNative) {
      // Already applied in an earlier prebuild pass over the same ios/
      // (idempotent - e.g. a second `withSceneLifecycle` run without
      // `--clean`). Nothing left to remove.
      return config;
    }

    if (!hasWindowLine || !hasStartReactNative) {
      throw new Error(
        '[withSceneLifecycle] ERROR: ios/app/AppDelegate.swift did not match the expected ' +
          'Expo SDK 55 template (problem.txt Problem 64). Refusing to guess which lines to ' +
          'remove - check ios/app/AppDelegate.swift against ' +
          'node_modules/expo/ios/AppDelegates templates and update plugins/withSceneLifecycle.js.'
      );
    }

    // SceneDelegate now owns the window and calls startReactNative once the
    // scene connects (willConnectTo), so AppDelegate must not do either -
    // doing both would create two windows / start React Native twice.
    contents = contents.replace(WINDOW_LINE, '').replace(START_REACT_NATIVE_BLOCK, '');
    config.modResults.contents = contents;

    return config;
  });
}

module.exports = withSceneLifecycle;
