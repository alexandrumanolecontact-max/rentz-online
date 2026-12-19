const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const REPO_ROOT = path.join(__dirname, '..');
const GENERATED_MANIFEST_PATH = path.join(__dirname, 'versionManifest.generated.json');
const GITHUB_COMMITS_URL =
  'https://api.github.com/repos/alexandrumanolecontact-max/rentz-online/commits?per_page=100';

/**
 * Istoricul complet de bază al commit-urilor (de la primul commit = V1.0),
 * astfel încât chiar și în medii cloud cu shallow clone (ex. Render --depth 1)
 * toate versiunile de la V1.0 în sus să fie păstrate integral, iar orice commit nou
 * făcut ulterior să crească automat versiunea cu +0.1.
 */
const SEEDED_COMMITS = [
  {
    hash: 'c8ce4baf02af930710f6fb9d51b8283389f9533d',
    shortHash: 'c8ce4ba',
    date: '2026-11-26T08:43:14+02:00',
    subject: 'Initial Rentz multiplayer game',
  },
  {
    hash: 'a83c222a232fa639bcb0d57580b7ac9142ad3865',
    shortHash: 'a83c222',
    date: '2026-11-26T09:42:40+02:00',
    subject: 'Add user accounts, login, and email password recovery',
  },
  {
    hash: '1a891b1d69151b5d96caa385e08c2c5ec8903327',
    shortHash: '1a891b1',
    date: '2026-11-26T10:06:59+02:00',
    subject: 'Harden Supabase profiles grants and RLS policies',
  },
  {
    hash: 'f3078297c90e71e2a634f802a2215781c20616d1',
    shortHash: 'f307829',
    date: '2026-11-26T10:25:37+02:00',
    subject: 'Prompt for in-game display name on first login',
  },
  {
    hash: '92886139a5e3f37b5a89616647e1340e3dea04d2',
    shortHash: '9288613',
    date: '2026-11-26T10:35:17+02:00',
    subject: 'Add Account Settings modal with 5-day nickname change cooldown',
  },
  {
    hash: 'fbb407318861fe3c2d767ba27a22aaa1f98d8642',
    shortHash: 'fbb4073',
    date: '2026-11-26T11:24:25+02:00',
    subject: 'Update subgames and custom scoring rules (9 subgames)',
  },
  {
    hash: '571b708557d20a5fc870ff2008a0978ad134b318',
    shortHash: '571b708',
    date: '2026-11-26T11:46:31+02:00',
    subject: 'Add Pe Vazute (x1) and Pe Nevazute (x2) blind mode',
  },
  {
    hash: 'c5cf37366947c6bfd441c7d67e1aceb47dd8642b',
    shortHash: 'c5cf373',
    date: '2026-11-26T11:57:05+02:00',
    subject: 'Update total scores immediately after each trick',
  },
  {
    hash: 'ffdc1f3fdcfa83bd3b99fe662498defab94e2ed1',
    shortHash: 'ffdc1f3',
    date: '2026-11-26T12:09:36+02:00',
    subject: 'Add 30s turn timer with 3s grace delay and random valid card fallback',
  },
  {
    hash: '0fac640c0f10d36d51fef4dbbe368fa5785f7654',
    shortHash: '0fac640',
    date: '2026-11-26T12:28:22+02:00',
    subject: 'Add Bot takeover on leave, 3-strike AFK mode (30-to-20s), and Resume Game',
  },
  {
    hash: '1349645e10ceefc69d1ebcbb5d52c32252c12191',
    shortHash: '1349645',
    date: '2026-11-26T12:38:29+02:00',
    subject: 'Add shared 30s (+3s) selection timer with Blind x2 random fallback',
  },
  {
    hash: 'bcb83823f7e9de20ea36fb1e5850322acf6a3add',
    shortHash: 'bcb8382',
    date: '2026-11-26T13:41:27+02:00',
    subject: 'Add itemized trick point breakdown for Totale Plus and Totale Minus',
  },
  {
    hash: '70032a83bc4984adb0465bb95889f320ed3fe00a',
    shortHash: '70032a8',
    date: '2026-11-26T13:47:15+02:00',
    subject: 'Auto-advance round summary after 3 seconds without confirmation button',
  },
  {
    hash: '857e3f413434962227d6bbcb23f4b5f8e8943cae',
    shortHash: '857e3f4',
    date: '2026-11-26T14:02:40+02:00',
    subject: 'Add 4+ capete Rentz refusal rule for Blind and Seen modes',
  },
  {
    hash: '9bb3079b4473a724db96b5663a0ec421f8f19de6',
    shortHash: '9bb3079',
    date: '2026-11-26T14:08:38+02:00',
    subject: 'Require 5+ capete for Rentz refusal in 3-player games (keep 4+ for 4-6p)',
  },
  {
    hash: '4f7fc50215c856c4f652d25238abc2c793a468af',
    shortHash: '4f7fc50',
    date: '2026-11-26T14:15:05+02:00',
    subject: 'Force normal x1 scoring and auto-start when player has 1 subgame left',
  },
  {
    hash: 'ca8d4004f08bee8310bb794a43b6436a6e9fe69a',
    shortHash: 'ca8d400',
    date: '2026-11-26T14:22:10+02:00',
    subject: 'Add exact 0-points final winner rule at game_over',
  },
  {
    hash: 'ac318f1ea61d1361332f17e9a8fd6689907c5b12',
    shortHash: 'ac318f1',
    date: '2026-11-26T14:34:06+02:00',
    subject: 'Add Profile Stats, SVG score evolution, last 20 match history, and leaderboard',
  },
  {
    hash: '65fe9ac66991e2a3267bf55d2d0ea1073f93b6a1',
    shortHash: '65fe9ac',
    date: '2026-11-26T14:42:57+02:00',
    subject: 'Add Android PWA install popup banner, manifest, icons, and standalone fullscreen mode',
  },
  {
    hash: '10831bdb64a9a49ed4fe6956e4df8ca4d5a9af8d',
    shortHash: '10831bd',
    date: '2026-11-26T15:02:53+02:00',
    subject: 'Expand Account Settings with gameplay, themes, audio, vibration, and password change',
  },
  {
    hash: 'b70248d361c90fc2cb7c8c527896f8c1dc8d182b',
    shortHash: 'b70248d',
    date: '2026-11-26T15:18:54+02:00',
    subject: 'Add custom profile avatars with crop/upload and live in-game display',
  },
  {
    hash: '8a497604bc1f2e47a35507681dfbb391c8bf5024',
    shortHash: '8a49760',
    date: '2026-12-02T20:58:07+02:00',
    subject: 'Add Public vs Private lobbies with customizable room settings and live room list',
  },
  {
    hash: '510b4f5113de76ed0f097bed633530a7dc6ca4b2',
    shortHash: '510b4f5',
    date: '2026-12-02T21:08:19+02:00',
    subject: 'Fix mobile menu header overflow for logout and account buttons',
  },
  {
    hash: 'd84d820240725e39570a92e3a7fd9ff312cbc604',
    shortHash: 'd84d820',
    date: '2026-12-02T21:13:18+02:00',
    subject: 'Add live online players counter on post-login menu',
  },
  {
    hash: '417631ed3e7160347341ab7534730f6cb3e11856',
    shortHash: '417631e',
    date: '2026-12-02T21:28:21+02:00',
    subject: 'Harden security: server-only DB writes/RPCs, CSP headers, anti-CSRF, and API/Socket rate limiting',
  },
  {
    hash: 'f3192cdfc4e8f62d25d7f5c1722c127f3be52dbb',
    shortHash: 'f3192cd',
    date: '2026-12-02T21:50:39+02:00',
    subject: 'Add full Google SEO package: Schema.org, dynamic sitemap/robots, rules guide page, and 1200x630 OG banner',
  },
  {
    hash: '9589e553b9be49ee99be5b41f87072363fe66436',
    shortHash: '9589e55',
    date: '2026-12-03T09:16:22+02:00',
    subject: 'Add smooth GPU card glide, trick gather/sweep, and deal cascade animations',
  },
  {
    hash: '55014f7cdcc45437678e8d5c980f5b87b9d5f74e',
    shortHash: '55014f7',
    date: '2026-12-03T09:32:37+02:00',
    subject: 'Add Smart Rentz Bot AI (card counting & subgame tactics) and + Add Bot in Lobby',
  },
  {
    hash: '01e1ae773a9d007c2849d8415d42efc8b0759efe',
    shortHash: '01e1ae7',
    date: '2026-12-03T09:41:00+02:00',
    subject: 'Add animated quick emoji reactions at table and lobby with anti-spam and Mute option',
  },
  {
    hash: '01b94848149e34a896a8de660155333970dd46e2',
    shortHash: '01b9484',
    date: '2026-12-03T10:05:08+02:00',
    subject: 'Fix Lobby Bot isBot flag in RentzGame so bots act immediately without 30s timer',
  },
  {
    hash: '6c1b108383921fabe48fb2dfa2e7a6744b2b1d3f',
    shortHash: '6c1b108',
    date: '2026-12-03T14:53:42+02:00',
    subject: 'Add Friends system, live online presence, pop-up room invites, and public player profile viewer',
  },
  {
    hash: '78770a36495147de9e5b544e1e9658bf08009af1',
    shortHash: '78770a3',
    date: '2026-12-03T17:22:09+02:00',
    subject: 'Stabilize phone-only game UI (<=600px) with locked HUD, seats, and single-row card fan',
  },
  {
    hash: 'ba292fd1cfe2086267793941ba538eb2d02e2dbc',
    shortHash: 'ba292fd',
    date: '2026-12-03T17:30:17+02:00',
    subject: 'Fix overlapping disabled cards transparency band on phone fan (<=600px)',
  },
  {
    hash: 'aa23e2bdf11b2075aecdef0a7f8702fc27d87675',
    shortHash: 'aa23e2b',
    date: '2026-12-06T20:47:39+02:00',
    subject: 'Add Admin Dashboard with live inspector, daily traffic chart, and strict two-account authorization',
  },
  {
    hash: 'a646a772adbdf656df64b00c574242bee7182ad8',
    shortHash: 'a646a77',
    date: '2026-12-06T21:05:37+02:00',
    subject: 'Eliminate login screen flash on startup with synchronous pre-paint session bootstrap and parallel socket init',
  },
  {
    hash: '4f5f2c4136813203d340649b04caa35dadd143a2',
    shortHash: '4f5f2c4',
    date: '2026-12-07T00:03:09+02:00',
    subject: 'Add corner game version badge (V1.0 + 0.1/commit) and Admin version history tab',
  },
  {
    hash: 'feb98adfd12ac28afca9c4581e7a9f87e04622b6',
    shortHash: 'feb98ad',
    date: '2026-12-07T00:11:56+02:00',
    subject: 'Enable full room settings configurator for Private Rooms',
  },
  {
    hash: 'a0660207e965e4db842980402d151b749b26206f',
    shortHash: 'a066020',
    date: '2026-12-07T00:23:01+02:00',
    subject: 'Add Doar Totale x2 (1x Totale Plus + 1x Totale Minus, both 2x Blind) game mode',
  },
  {
    hash: '1af589d86c33e6924b95a3d95fc539766ea386d3',
    shortHash: '1af589d',
    date: '2026-12-07T08:58:42+02:00',
    subject: 'Show blind rounds percentage alongside count in profile statistics',
  },
  {
    hash: '92163b42acde18a60e2c5ac2304b001926b8397f',
    shortHash: '92163b4',
    date: '2026-12-07T09:10:59+02:00',
    subject: 'Display prominent subgame announcement overlay on table until first card or timeout',
  },
  {
    hash: '948e405af502fd84cd447a1774f6cec70067b572',
    shortHash: '948e405',
    date: '2026-12-07T14:34:29+02:00',
    subject: 'Add Doar Rentz game mode (2x/player, classic 400/200/100 scoring, capete reshuffle)',
  },
  {
    hash: 'fa1c1fbf4bc425772ea0a3f42899c302aaa71e43',
    shortHash: 'fa1c1fb',
    date: '2026-12-07T14:57:17+02:00',
    subject: 'Compute blind rounds percentage exclusively from rounds with a seen/blind choice',
  },
  {
    hash: '421de99e36e9a11267cafc5d6e86b7b383e43d5c',
    shortHash: '421de99',
    date: '2026-12-07T15:37:13+02:00',
    subject: 'Add Guest Demo mode (instant match with smart bots, no account required)',
  },
  {
    hash: '522ddfaf95447aec777dea648c6ac86627e2c2ad',
    shortHash: '522ddfa',
    date: '2026-12-07T15:56:34+02:00',
    subject: 'Redesign playing cards with custom classic SVG pips, royal court art, and luxury backs',
  },
  {
    hash: 'a4c3d5eea92576a86622601d5cd63cf257f9c315',
    shortHash: 'a4c3d5e',
    date: '2026-12-13T20:46:53+02:00',
    subject: 'Switch cards to classic Bicycle Poker style and fix mobile card corner interleaving bug',
  },
  {
    hash: '8e8dc132bedf567801a7528676a3ca83ea0e22b7',
    shortHash: '8e8dc13',
    date: '2026-12-16T21:21:19+02:00',
    subject: 'Add optional extra Rentz Minus subgame (-400/-200/-100) for full matches',
  },
];

function formatVersionFromIndex(zeroBasedIndex) {
  const tenths = 10 + Math.max(0, Number(zeroBasedIndex) || 0);
  const major = Math.floor(tenths / 10);
  const minor = tenths % 10;
  return `V${major}.${minor}`;
}

function findGitExecutable() {
  const candidates = [
    'git',
    'C:\\Program Files\\Git\\cmd\\git.exe',
    'C:\\Program Files (x86)\\Git\\cmd\\git.exe',
  ];
  for (const bin of candidates) {
    try {
      execFileSync(bin, ['--version'], { stdio: 'ignore', timeout: 2500 });
      return bin;
    } catch {
      // Continuăm căutarea
    }
  }
  return null;
}

function readGitLogCommits() {
  const gitBin = findGitExecutable();
  if (!gitBin) return [];

  try {
    const out = execFileSync(
      gitBin,
      ['log', '--reverse', '--pretty=format:%H|%h|%cI|%s'],
      {
        cwd: REPO_ROOT,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
        timeout: 4000,
      }
    );

    return out
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const p1 = line.indexOf('|');
        const p2 = line.indexOf('|', p1 + 1);
        const p3 = line.indexOf('|', p2 + 1);
        if (p1 === -1 || p2 === -1 || p3 === -1) return null;
        const hash = line.slice(0, p1).trim();
        const shortHash = line.slice(p1 + 1, p2).trim() || hash.slice(0, 7);
        const date = line.slice(p2 + 1, p3).trim();
        const subject = line.slice(p3 + 1).trim();
        return { hash, shortHash, date, subject };
      })
      .filter(Boolean);
  } catch {
    return [];
  }
}

function readGeneratedManifestCommits() {
  try {
    if (!fs.existsSync(GENERATED_MANIFEST_PATH)) return [];
    const parsed = JSON.parse(fs.readFileSync(GENERATED_MANIFEST_PATH, 'utf8'));
    return Array.isArray(parsed?.commits) ? parsed.commits : [];
  } catch {
    return [];
  }
}

function mergeCommitLists(...lists) {
  const merged = [];
  const seenShort = new Set();
  const seenFull = new Set();

  for (const list of lists) {
    if (!Array.isArray(list)) continue;
    for (const item of list) {
      if (!item || !item.subject) continue;
      const full = String(item.hash || '').trim().toLowerCase();
      const short = String(item.shortHash || full.slice(0, 7)).trim().toLowerCase();
      if ((full && seenFull.has(full)) || (short && seenShort.has(short))) {
        continue;
      }
      if (full) seenFull.add(full);
      if (short) seenShort.add(short);
      merged.push({
        hash: full || short,
        shortHash: short || full.slice(0, 7),
        date: item.date || null,
        subject: String(item.subject).trim(),
      });
    }
  }

  return merged;
}

function assignVersionLabels(commits) {
  return commits.map((c, idx) => ({
    version: formatVersionFromIndex(idx),
    commitNumber: idx + 1,
    hash: c.hash,
    shortHash: c.shortHash || c.hash.slice(0, 7),
    date: c.date,
    subject: c.subject,
    isInitial: idx === 0,
    isLatest: idx === commits.length - 1,
  }));
}

let cachedHistory = null;

function buildInitialVersionHistory() {
  const fromManifest = readGeneratedManifestCommits();
  const fromGit = readGitLogCommits();
  const merged = mergeCommitLists(SEEDED_COMMITS, fromManifest, fromGit);

  // Dacă rulăm pe Render fără .git și RENDER_GIT_COMMIT nu este încă în listă, îl adăugăm ca ultimă versiune
  const renderCommit = String(process.env.RENDER_GIT_COMMIT || '').trim().toLowerCase();
  if (renderCommit && renderCommit.length >= 7) {
    const short = renderCommit.slice(0, 7);
    const exists = merged.some(
      (c) => c.hash === renderCommit || c.shortHash === short
    );
    if (!exists) {
      merged.push({
        hash: renderCommit,
        shortHash: short,
        date: new Date().toISOString(),
        subject: process.env.RENDER_GIT_COMMIT_MESSAGE || `Release commit #${short}`,
      });
    }
  }

  return assignVersionLabels(merged);
}

function getVersionHistory() {
  if (!cachedHistory) {
    cachedHistory = buildInitialVersionHistory();
  }
  return cachedHistory;
}

function getCurrentVersionInfo() {
  const list = getVersionHistory();
  return (
    list[list.length - 1] || {
      version: 'V1.0',
      commitNumber: 1,
      shortHash: 'c8ce4ba',
      subject: 'Initial Rentz multiplayer game',
    }
  );
}

/**
 * În cazul în care serverul cloud folosește shallow clone (--depth 1) și s-au adunat mai multe commit-uri
 * între ultimul snapshot și HEAD, sincronizăm o singură dată la pornire din GitHub API (dacă repo-ul este public).
 */
async function syncVersionHistoryFromGitHubIfShallow() {
  const current = getVersionHistory();
  const isShallow = fs.existsSync(path.join(REPO_ROOT, '.git', 'shallow'));
  const hasRenderCommit = Boolean(process.env.RENDER_GIT_COMMIT);
  if (!isShallow && !hasRenderCommit) return;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);
    const resp = await fetch(GITHUB_COMMITS_URL, {
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': 'RentzOnline-VersionSync',
      },
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!resp.ok) return;

    const ghCommits = await resp.json();
    if (!Array.isArray(ghCommits) || ghCommits.length === 0) return;

    const chronological = ghCommits
      .slice()
      .reverse()
      .map((entry) => {
        const sha = String(entry?.sha || '').trim().toLowerCase();
        const firstLine = String(entry?.commit?.message || '')
          .split(/\r?\n/)[0]
          .trim();
        const date = entry?.commit?.committer?.date || entry?.commit?.author?.date || null;
        if (!sha || !firstLine) return null;
        return {
          hash: sha,
          shortHash: sha.slice(0, 7),
          date,
          subject: firstLine,
        };
      })
      .filter(Boolean);

    const rawCurrent = current.map((c) => ({
      hash: c.hash,
      shortHash: c.shortHash,
      date: c.date,
      subject: c.subject,
    }));

    // Eliminăm un eventual placeholder generic creat doar din RENDER_GIT_COMMIT înainte de merge
    const cleanedBase = rawCurrent.filter(
      (c) => !String(c.subject || '').startsWith('Release commit #')
    );

    cachedHistory = assignVersionLabels(mergeCommitLists(SEEDED_COMMITS, cleanedBase, chronological));
  } catch {
    // Ignorăm silențios dacă nu există acces la rețea sau repo-ul este privat
  }
}

module.exports = {
  SEEDED_COMMITS,
  GENERATED_MANIFEST_PATH,
  formatVersionFromIndex,
  readGitLogCommits,
  mergeCommitLists,
  assignVersionLabels,
  getVersionHistory,
  getCurrentVersionInfo,
  syncVersionHistoryFromGitHubIfShallow,
};
