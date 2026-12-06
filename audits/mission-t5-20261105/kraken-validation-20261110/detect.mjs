import { LocalBackend } from '/Users/matissdornier/purama/.worktrees/gitnexus-expo-router-source/gitnexus/dist/mcp/local/local-backend.js';
import { writeSync } from 'node:fs';
const backend = new LocalBackend();
try {
  if (!await backend.init()) throw new Error('Private index unavailable');
  const result = await backend.callTool('detect_changes', {
    repo: 'midas-t5-kraken-delta-20261110',
    worktree: process.cwd(), scope: 'all',
  });
  writeSync(1, JSON.stringify(result, null, 2) + '\n');
  if (result.error || result.partial || result.truncated) process.exitCode = 1;
} finally { await backend.dispose(); }
