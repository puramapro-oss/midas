// Launches Playwright on Node 24. Does not rewrite PATH for other projects.
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveNode24 } from './node24-bin.mjs';

const node24 = resolveNode24();
process.stderr.write(`MIDAS_PLAYWRIGHT_NODE ${node24.version} ${node24.bin}\n`);
const root = fileURLToPath(new URL('../../', import.meta.url));
const cli = path.join(root, 'node_modules/playwright/cli.js');
const child = spawn(node24.bin, [cli, ...process.argv.slice(2)], { stdio: 'inherit' });
for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => child.kill(signal));
child.on('exit', (code, signal) => { process.exit(code ?? (signal ? 1 : 0)); });
