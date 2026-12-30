const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const pkgPath = path.join(root, 'package.json');
const tauriConfPath = path.join(root, 'src-tauri', 'tauri.conf.json');
const cargoTomlPath = path.join(root, 'src-tauri', 'Cargo.toml');
const versionPath = path.join(root, 'public', 'version.json');
const changelogPath = path.join(root, 'CHANGELOG.md');

const args = process.argv.slice(2);
const targetArg = args.find((a) => !a.startsWith('--')) || 'patch';

function readFlag(name) {
  const idx = args.indexOf(name);
  if (idx >= 0 && idx + 1 < args.length) return args[idx + 1];
  const prefix = `${name}=`;
  const inline = args.find((a) => a.startsWith(prefix));
  return inline ? inline.slice(prefix.length) : null;
}

const releaseNotesArg = readFlag('--notes');
const minVersionArg = readFlag('--min');

const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
const parts = pkg.version.split('.').map((n) => parseInt(n, 10) || 0);
while (parts.length < 3) parts.push(0);

let nextVersion;
if (/^\d+\.\d+\.\d+$/.test(targetArg)) {
  nextVersion = targetArg;
} else if (targetArg === 'major') {
  nextVersion = `${parts[0] + 1}.0.0`;
} else if (targetArg === 'minor') {
  nextVersion = `${parts[0]}.${parts[1] + 1}.0`;
} else {
  nextVersion = `${parts[0]}.${parts[1]}.${parts[2] + 1}`;
}

const minRequiredVersion =
  minVersionArg && /^\d+\.\d+\.\d+$/.test(minVersionArg) ? minVersionArg : nextVersion;
const releaseNotes = (
  releaseNotesArg || `Maintenance & stability update v${nextVersion}`
).trim();

// 1. package.json
pkg.version = nextVersion;
fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n', 'utf8');

// 2. src-tauri/tauri.conf.json
if (fs.existsSync(tauriConfPath)) {
  const tauriConf = JSON.parse(fs.readFileSync(tauriConfPath, 'utf8'));
  tauriConf.version = nextVersion;
  fs.writeFileSync(tauriConfPath, JSON.stringify(tauriConf, null, 2) + '\n', 'utf8');
}

// 3. src-tauri/Cargo.toml (only top-level [package] version)
if (fs.existsSync(cargoTomlPath)) {
  const cargo = fs.readFileSync(cargoTomlPath, 'utf8');
  const updatedCargo = cargo.replace(
    /(\[package\][\s\S]*?^version\s*=\s*")[^"]*(")/m,
    `$1${nextVersion}$2`
  );
  fs.writeFileSync(cargoTomlPath, updatedCargo, 'utf8');
}

// 4. public/version.json
const versionManifest = {
  version: nextVersion,
  minRequiredVersion,
  releaseNotes,
  updatedAt: new Date().toISOString(),
};
fs.writeFileSync(versionPath, JSON.stringify(versionManifest, null, 2) + '\n', 'utf8');

// 5. CHANGELOG.md
const dateStr = new Date().toISOString().slice(0, 10);
const entry = `## [${nextVersion}] - ${dateStr}\n- ${releaseNotes}\n\n`;
const existing = fs.existsSync(changelogPath)
  ? fs.readFileSync(changelogPath, 'utf8')
  : '# Changelog — Umair Autos ERP\n\n';
if (!existing.includes(`## [${nextVersion}]`) && !existing.includes(`## v${nextVersion}`)) {
  const headerEnd = existing.indexOf('\n\n') + 2;
  const updated =
    headerEnd > 1
      ? existing.slice(0, headerEnd) + entry + existing.slice(headerEnd)
      : existing + '\n' + entry;
  fs.writeFileSync(changelogPath, updated, 'utf8');
}

console.log(
  `Synced v${nextVersion} across package.json, src-tauri/tauri.conf.json, src-tauri/Cargo.toml, public/version.json, and CHANGELOG.md.`
);
console.log('Next steps to ship this update to all installed client systems:');
console.log(`  git add -A && git commit -m "chore(release): v${nextVersion}"`);
console.log(`  git tag -a v${nextVersion} -m "Umair Autos ERP v${nextVersion}"`);
console.log('  git push origin main --follow-tags');
