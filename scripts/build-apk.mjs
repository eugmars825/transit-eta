import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..');
const androidDir = path.join(projectRoot, 'android');

const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const npxCmd = process.platform === 'win32' ? 'npx.cmd' : 'npx';
const gradlewCmd = process.platform === 'win32' ? 'gradlew.bat' : './gradlew';

function findJavaHome() {
  const candidates = [
    process.env.JAVA_HOME,
    path.join(process.env.LOCALAPPDATA ?? '', 'Android', 'jdk-21'),
    'C:\\Program Files\\Android\\Android Studio\\jbr',
  ].filter(Boolean);
  for (const base of candidates) {
    const direct = path.join(base, 'bin', process.platform === 'win32' ? 'java.exe' : 'java');
    if (fs.existsSync(direct)) return base;
  }
  return process.env.JAVA_HOME ?? '';
}

function findAndroidSdk() {
  const candidates = [
    process.env.ANDROID_HOME,
    process.env.ANDROID_SDK_ROOT,
    path.join(process.env.LOCALAPPDATA ?? '', 'Android', 'Sdk'),
  ].filter(Boolean);
  for (const dir of candidates) {
    if (fs.existsSync(dir)) return dir;
  }
  return '';
}

function run(cmd, args, cwd, env = process.env) {
  console.log(`\n> ${cmd} ${args.join(' ')}`);
  const needsShell = process.platform === 'win32' && /\.(cmd|bat)$/i.test(cmd);
  execFileSync(cmd, args, {
    cwd,
    env,
    stdio: 'inherit',
    shell: needsShell,
  });
}

const javaHome = findJavaHome();
const androidHome = findAndroidSdk();
if (!javaHome) throw new Error('JDK 21 not found.');
if (!androidHome) throw new Error('Android SDK not found.');

const buildEnv = {
  ...process.env,
  JAVA_HOME: javaHome,
  ANDROID_HOME: androidHome,
  ANDROID_SDK_ROOT: androidHome,
  PATH: `${path.join(javaHome, 'bin')}${path.delimiter}${process.env.PATH ?? ''}`,
};

// Ensure persistent release keystore so versions install over each other cleanly
const keystorePath = path.join(androidDir, 'transit-eta-release.jks');
const keystorePropsPath = path.join(androidDir, 'keystore.properties');
if (!fs.existsSync(keystorePath)) {
  const keytool = path.join(javaHome, 'bin', process.platform === 'win32' ? 'keytool.exe' : 'keytool');
  run(
    keytool,
    [
      '-genkeypair',
      '-v',
      '-keystore',
      keystorePath,
      '-alias',
      'transiteta',
      '-keyalg',
      'RSA',
      '-keysize',
      '2048',
      '-validity',
      '10000',
      '-storepass',
      'TransitEtaHK2026!',
      '-keypass',
      'TransitEtaHK2026!',
      '-dname',
      'CN=Transit ETA HK, O=Leung, L=Hong Kong, C=HK',
    ],
    androidDir,
    buildEnv
  );
}
if (!fs.existsSync(keystorePropsPath)) {
  fs.writeFileSync(
    keystorePropsPath,
    [
      'storeFile=../transit-eta-release.jks',
      'storePassword=TransitEtaHK2026!',
      'keyAlias=transiteta',
      'keyPassword=TransitEtaHK2026!',
    ].join('\n') + '\n',
    'utf8'
  );
}

// 1. Build standalone web bundle for APK
run(npmCmd, ['run', 'build'], projectRoot, {
  ...buildEnv,
  VITE_EDITION: 'standalone',
  VITE_BASE_PATH: '/',
});

// 2. Sync Capacitor Android
run(npxCmd, ['cap', 'sync', 'android'], projectRoot, buildEnv);

// 3. Configure SDK local.properties & clean old app build
const escapedSdk = androidHome.replace(/\\/g, '\\\\').replace(/:/g, '\\:');
fs.writeFileSync(path.join(androidDir, 'local.properties'), `sdk.dir=${escapedSdk}\n`, 'utf8');
const androidAppBuildDir = path.join(androidDir, 'app', 'build');
if (fs.existsSync(androidAppBuildDir)) {
  fs.rmSync(androidAppBuildDir, { recursive: true, force: true });
}

// 4. Assemble signed release APK
run(path.join(androidDir, gradlewCmd), ['assembleRelease', '--no-daemon'], androidDir, buildEnv);

const builtApk = path.join(androidDir, 'app', 'build', 'outputs', 'apk', 'release', 'app-release.apk');
if (!fs.existsSync(builtApk)) {
  throw new Error(`Expected release APK not found at ${builtApk}`);
}

// 5. Verify signature with apksigner & dump permissions with aapt2
const buildToolsDir = path.join(androidHome, 'build-tools');
const buildToolVersions = fs.readdirSync(buildToolsDir).sort().reverse();
const apksignerName = process.platform === 'win32' ? 'apksigner.bat' : 'apksigner';
const apksignerPath = buildToolVersions
  .map((ver) => path.join(buildToolsDir, ver, apksignerName))
  .find((p) => fs.existsSync(p));
if (!apksignerPath) throw new Error('apksigner not found');
run(apksignerPath, ['verify', '--verbose', builtApk], projectRoot, buildEnv);

const aapt2Name = process.platform === 'win32' ? 'aapt2.exe' : 'aapt2';
const aapt2Path = buildToolVersions
  .map((ver) => path.join(buildToolsDir, ver, aapt2Name))
  .find((p) => fs.existsSync(p));
if (aapt2Path) {
  run(aapt2Path, ['dump', 'permissions', builtApk], projectRoot, buildEnv);
}

// 6. Export APK
const pkg = JSON.parse(fs.readFileSync(path.join(projectRoot, 'package.json'), 'utf8'));
const destApk = path.join(projectRoot, `TransitETA-v${pkg.version}.apk`);
fs.copyFileSync(builtApk, destApk);
const sizeMb = (fs.statSync(destApk).size / (1024 * 1024)).toFixed(2);
console.log(`\nTransit ETA signed release APK ready (${sizeMb} MB): ${destApk}`);
