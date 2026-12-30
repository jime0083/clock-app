const { withDangerousMod } = require('@expo/config-plugins');
const fs = require('fs');
const path = require('path');

const MIN_DEPLOYMENT_TARGET = '17.0';
const MARKER = 'Problem 59: force IPHONEOS_DEPLOYMENT_TARGET';
const ANCHOR = 'react_native_post_install(';
// The closing `)` of the multi-line `react_native_post_install(...)` call,
// still inside the `post_install do |installer| ... end` block.
const CLOSE_PATTERN = '\n    )\n';

const INSERTED_BLOCK = `
    # ${MARKER}
    # Xcode 27.3 raised the minimum IPHONEOS_DEPLOYMENT_TARGET it accepts to
    # 15.0, but some Pods still create sub-targets with an older value
    # (e.g. 12.0), which fails the build (problem.txt Problem 59). Force
    # every Pod target up to ${MIN_DEPLOYMENT_TARGET} to match app.config.ts / Podfile.properties.json.
    installer.pods_project.targets.each do |target|
      target.build_configurations.each do |build_configuration|
        current_target = build_configuration.build_settings['IPHONEOS_DEPLOYMENT_TARGET']
        if current_target.nil? || Gem::Version.new(current_target) < Gem::Version.new('${MIN_DEPLOYMENT_TARGET}')
          build_configuration.build_settings['IPHONEOS_DEPLOYMENT_TARGET'] = '${MIN_DEPLOYMENT_TARGET}'
        end
      end
    end
`;

/**
 * Config plugin to insert a `post_install` fix-up into the Podfile that
 * raises every Pod target's IPHONEOS_DEPLOYMENT_TARGET to
 * ${MIN_DEPLOYMENT_TARGET} (problem.txt Problem 59). Without this, Xcode
 * 27.3 refuses to build some Pods' sub-targets that still declare an older
 * deployment target (e.g. 12.0), even though app.config.ts / expo-build-properties
 * set the app target's deployment target correctly.
 */
function withPodfileDeploymentTarget(config) {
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
          `[withPodfileDeploymentTarget] Warning: could not find "${ANCHOR}" in Podfile, ` +
            'IPHONEOS_DEPLOYMENT_TARGET override was not inserted'
        );
        return config;
      }

      const closeIndex = contents.indexOf(CLOSE_PATTERN, anchorIndex);
      if (closeIndex === -1) {
        console.warn(
          '[withPodfileDeploymentTarget] Warning: could not find the end of the ' +
            'react_native_post_install(...) call in Podfile, IPHONEOS_DEPLOYMENT_TARGET ' +
            'override was not inserted'
        );
        return config;
      }

      const insertAt = closeIndex + CLOSE_PATTERN.length;
      const updatedContents =
        contents.slice(0, insertAt) + INSERTED_BLOCK + contents.slice(insertAt);

      fs.writeFileSync(podfilePath, updatedContents);
      console.warn(
        '[withPodfileDeploymentTarget] Added IPHONEOS_DEPLOYMENT_TARGET override to Podfile'
      );

      return config;
    },
  ]);
}

module.exports = withPodfileDeploymentTarget;
