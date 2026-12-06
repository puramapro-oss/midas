import fs from 'node:fs';
import { nixStoreModeLayer } from './nix-store-layer.mjs';

const target = process.argv[2];
if (!target) {
  process.stderr.write('LAYER_PATH_REQUIRED\n');
  process.exit(2);
}
fs.writeFileSync(target, nixStoreModeLayer({ uid: 0, gid: 30000, mtime: 1746455484 }));
