import { spawnSync } from 'node:child_process';

export function reportStorage(argv = []) {
  if (argv.some(arg => arg === '--delete' || arg === '--prune' || arg.startsWith('--rm'))) {
    throw new Error('DELETION_REFUSED');
  }
  const df = spawnSync('df', ['-h', '/', '/Volumes/PURAMA BACKUP'], { encoding: 'utf8' });
  if (df.status !== 0) throw new Error('DF_FAILED');
  return Object.freeze({ deleted: 0, df: df.stdout });
}

if (import.meta.url === new URL(`file://${process.argv[1]}`).href || process.argv[1]?.endsWith('storage-report.mjs')) {
  const result = reportStorage(process.argv.slice(2));
  process.stdout.write(result.df);
  process.stdout.write('deleted 0\n');
}
