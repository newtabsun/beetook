// Expo config plugin: copies gpupixel-release.aar into android/app/libs and adds
// `implementation files('libs/gpupixel-release.aar')` to android/app/build.gradle on prebuild.
const fs = require('fs');
const path = require('path');
const { withAppBuildGradle, withDangerousMod } = require('@expo/config-plugins');

const AAR = path.join(__dirname, '..', 'android', 'libs', 'gpupixel-release.aar');
const LINE = "    implementation files('libs/gpupixel-release.aar')";

module.exports = function withGpuPixel(config) {
  config = withDangerousMod(config, ['android', async (c) => {
    const libs = path.join(c.modRequest.platformProjectRoot, 'app', 'libs');
    fs.mkdirSync(libs, { recursive: true });
    fs.copyFileSync(AAR, path.join(libs, 'gpupixel-release.aar'));
    return c;
  }]);
  return withAppBuildGradle(config, (c) => {
    if (!c.modResults.contents.includes('gpupixel-release.aar')) {
      c.modResults.contents = c.modResults.contents.replace(/dependencies\s*\{/, (m) => `${m}\n${LINE}`);
    }
    return c;
  });
};
