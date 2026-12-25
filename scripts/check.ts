import { join } from 'node:path';
import { chainFaults } from './chain';
import { visitAll } from './dapps';
import { read } from './registry';

const { registry, faults } = read(join(import.meta.dir, '..', 'data'));
// With --files, no request leaves the computer. With --dapps, it visits the dapps and not the contracts:
// a dapp can move at any time, and that must not stop a change to something else.
if (process.argv.includes('--dapps')) {
  for (const { fault, note } of await visitAll(registry.dapps)) {
    if (fault) faults.push(fault);
    if (note) console.warn(`? ${note}`);
  }
} else if (!process.argv.includes('--files')) faults.push(...(await chainFaults(registry)));
for (const fault of faults) console.error(`✗ data/${fault}`);
if (faults.length) process.exit(1);
console.log(`✓ ${registry.tokens.length} tokens, ${registry.groups.length} groups, ${registry.networks.length} networks, ${registry.dapps.length} dapps`);
