const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const tauriConfPath = path.join(root, 'src-tauri', 'tauri.conf.json');
const cargoTomlPath = path.join(root, 'src-tauri', 'Cargo.toml');
const versionJsonPath = path.join(root, 'public', 'version.json');

const expected = pkg.version;
const semverRe = /^\d+\.\d+\.\d+$/;
if (!semverRe.test(expected)) {
  console.error(`Invalid package.json semver version: "${expected}"`);
  process.exit(1);
}

const checks = [{ file: 'package.json', version: expected }];

if (fs.existsSync(tauriConfPath)) {
  const tauriConf = JSON.parse(fs.readFileSync(tauriConfPath, 'utf8'));
  checks.push({ file: 'src-tauri/tauri.conf.json', version: tauriConf.version });
}

if (fs.existsSync(cargoTomlPath)) {
  const cargo = fs.readFileSync(cargoTomlPath, 'utf8');
  const pkgSection = cargo.split(/\n\[/)[0] || cargo;
  const match = pkgSection.match(/^version\s*=\s*"([^"]+)"/m);
  checks.push({ file: 'src-tauri/Cargo.toml', version: match ? match[1] : '<missing>' });
}

if (fs.existsSync(versionJsonPath)) {
  const versionJson = JSON.parse(fs.readFileSync(versionJsonPath, 'utf8'));
  checks.push({ file: 'public/version.json', version: versionJson.version });
}

const mismatches = checks.filter((c) => c.version !== expected);
if (mismatches.length > 0) {
  console.error(`Version parity check FAILED (expected ${expected}):`);
  for (const c of checks) {
    console.error(`  - ${c.file}: ${c.version}`);
  }
  console.error('Run: npm run bump ' + expected);
  process.exit(1);
}

console.log(`Version parity OK: v${expected} across ${checks.length} files.`);
