const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const {
  SEEDED_COMMITS,
  GENERATED_MANIFEST_PATH,
  readGitLogCommits,
  mergeCommitLists,
  formatVersionFromIndex,
} = require('../server/versionHistory');

const REPO_ROOT = path.join(__dirname, '..');

function tryUnshallowGitRepo() {
  const shallowFile = path.join(REPO_ROOT, '.git', 'shallow');
  if (!fs.existsSync(shallowFile)) return;
  try {
    execFileSync('git', ['fetch', '--unshallow', '--quiet'], {
      cwd: REPO_ROOT,
      stdio: 'ignore',
      timeout: 8000,
    });
  } catch {
    // Continuăm normal chiar dacă unshallow nu este permis în mediul de build
  }
}

function main() {
  tryUnshallowGitRepo();
  const gitCommits = readGitLogCommits();
  const merged = mergeCommitLists(SEEDED_COMMITS, gitCommits);
  const latestVersion = formatVersionFromIndex(merged.length - 1);

  fs.writeFileSync(
    GENERATED_MANIFEST_PATH,
    JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        latestVersion,
        totalCommits: merged.length,
        commits: merged,
      },
      null,
      2
    ),
    'utf8'
  );
}

try {
  main();
} catch {
  // Nu blocăm niciodată npm install în caz de restricții de fișiere
}
