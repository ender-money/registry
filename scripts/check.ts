import { join } from 'node:path';
import { chainFaults } from './chain';
import { read } from './registry';

const { registry, faults } = read(join(import.meta.dir, '..'));
// With --files, no request leaves the computer.
if (!process.argv.includes('--files')) faults.push(...(await chainFaults(registry)));
for (const fault of faults) console.error(`✗ ${fault}`);
if (faults.length) process.exit(1);
console.log(`✓ ${registry.tokens.length} tokens, ${registry.groups.length} groups, ${registry.networks.length} networks`);
