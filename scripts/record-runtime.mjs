import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execSync } from 'node:child_process';

// Capture a build-environment snapshot for observability / build reproduction.
//
// SECURITY: We deliberately do NOT dump all of process.env here. This file is
// written into public/ which Vite copies verbatim into dist/ and serves as a
// world-readable static asset at the site root. Dumping process.env would leak
// every CI/deployment secret (tokens, keys, credentials) to anyone who fetches
// /runtime-config.json. Instead we write an explicit allowlist of non-sensitive
// values that are safe to publish and are enough to reproduce a build.

function safeGit(cmd) {
  try {
    return execSync(cmd, { stdio: ['ignore', 'pipe', 'ignore'] })
      .toString()
      .trim();
  } catch {
    return null;
  }
}

const snapshot = {
  generatedAt: new Date().toISOString(),
  node: process.version,
  platform: process.platform,
  arch: process.arch,
  osRelease: os.release(),
  // Non-sensitive CI build identifiers (safe to publish). We read specific keys
  // rather than the whole environment so no secret can slip in.
  ci: process.env.CI ?? null,
  nodeEnv: process.env.NODE_ENV ?? null,
  gitCommit: safeGit('git rev-parse HEAD'),
  gitBranch: safeGit('git rev-parse --abbrev-ref HEAD'),
  // Build provenance for supply-chain attestation. These are published too.
  deployDomain: process.env.DR_DOMAIN ?? null,
  repo: process.env.GITHUB_REPOSITORY ?? null,
  actor: process.env.GITHUB_ACTOR ?? null,
  runId: process.env.GITHUB_RUN_ID ?? null,
  ref: process.env.GITHUB_REF ?? null,
};

const out = path.join(process.cwd(), 'public', 'runtime-config.json');
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, JSON.stringify(snapshot, null, 2));
console.log('runtime-config written');
