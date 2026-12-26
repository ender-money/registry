import { copyFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { read } from './registry';

/** Writes `dist/v1`: `registry.json` with everything, and the icons at the paths that it names. */
const root = join(import.meta.dir, '..');
const data = join(root, 'data');
const { registry, faults } = read(data);
if (faults.length) throw new Error(`The registry has faults:\n${faults.join('\n')}`);

const out = join(root, 'dist', 'v1');
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
// The RPCs are for the checks only.
const networks = registry.networks.map(({ rpc: _, ...n }) => n);
writeFileSync(join(out, 'registry.json'), `${JSON.stringify({ version: 1, ...registry, networks }, null, 2)}\n`);
for (const { icon } of [...registry.networks, ...registry.groups, ...registry.tokens, ...registry.dapps]) {
  if (!icon) continue;
  mkdirSync(dirname(join(out, icon)), { recursive: true });
  copyFileSync(join(data, icon), join(out, icon));
}
console.log(`dist/v1/registry.json: ${registry.tokens.length} tokens, ${registry.groups.length} groups, ${registry.dapps.length} dapps`);
