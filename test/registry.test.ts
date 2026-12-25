import { afterEach, expect, test } from 'bun:test';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { decodeText, tokenFaults } from '../scripts/chain';
import { visit } from '../scripts/dapps';
import { type Dapp, iconFaults, read, type Token } from '../scripts/registry';

const ROOT = join(import.meta.dir, '..', 'data');
const USDC = 'tokens/ethereum/usdc';
const made: string[] = [];
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true });
});
/** The faults of a copy of the registry with one change. */
const faultsAfter = (change: (dir: string) => void): string => {
  const dir = mkdtempSync(join(tmpdir(), 'registry-'));
  made.push(dir);
  cpSync(ROOT, dir, { recursive: true });
  change(dir);
  return read(dir).faults.join('\n');
};
const put = (path: string, o: object) => (dir: string) => writeFileSync(join(dir, path), `${JSON.stringify(o, null, 2)}\n`);
const edit = (path: string, o: object) => (dir: string) => put(path, { ...(JSON.parse(readFileSync(join(dir, path), 'utf8')) as object), ...o })(dir);
const FAKE = { address: `0x${'1'.repeat(40)}`, symbol: 'USDC', name: 'USD Coin', decimals: 6, kind: 'issued', by: 'Circle', group: 'usd-coin' };

test('the registry has no faults', () => {
  expect(read(ROOT).faults).toEqual([]);
});

test('each file is one token of one network', () => {
  // A second token with a known symbol: only under a name that shows it, and never at the same address.
  expect(faultsAfter(put('tokens/ethereum/usdc-other.json', FAKE))).toBe('');
  expect(faultsAfter(put('tokens/ethereum/circle.json', FAKE))).toContain('the name must be the symbol');
  expect(faultsAfter(put('tokens/ethereum/USDC-2.json', FAKE))).toContain('the name must be lower case');
  expect(faultsAfter(put('tokens/ethereum/usdc-other.json', { ...FAKE, address: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48' }))).toContain('tokens/ethereum/usdc-other.json has the address');
  expect(faultsAfter(edit(`${USDC}.json`, { address: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48' }))).toContain('"address" must be');
  expect(faultsAfter(edit(`${USDC}.json`, { address: undefined }))).toContain('a token needs "address"');
  expect(faultsAfter(edit('tokens/ethereum/eth.json', { kind: 'issued', by: 'Circle' }))).toContain('a token needs "address"');
  expect(faultsAfter((dir) => rmSync(join(dir, 'tokens/ethereum/eth.json')))).toContain('no token in tokens/ethereum has the kind "native"');
});

test('a network has a file, an icon and its own chain ID', () => {
  expect(faultsAfter((dir) => rmSync(join(dir, 'networks/ethereum.json')))).toContain('there is no good networks/ethereum.json');
  expect(faultsAfter((dir) => rmSync(join(dir, 'networks/ethereum.svg')))).toContain('networks/ethereum.json: there is no icon');
  expect(faultsAfter(edit('networks/ethereum.json', { chainId: 56 }))).toContain('has the chain ID 56 too');
  expect(faultsAfter(edit('networks/ethereum.json', { description: undefined }))).toContain('"description" must be');
  expect(faultsAfter(edit('groups/dai.json', { about: '' }))).toContain('"about" must be');
});

test('a dapp has full domains that no other dapp has', () => {
  const at = 'dapps/uniswap.json';
  expect(faultsAfter(edit(at, { domains: ['*.uniswap.org'] }))).toContain('"domains" must be');
  expect(faultsAfter(edit(at, { domains: ['app.uniswap.org', 'xn--niswap-8ya.org'] }))).toContain('"domains" must be');
  expect(faultsAfter(edit(at, { domains: ['uniswap.org'] }))).toContain('"domains" must have the host of "url"');
  expect(faultsAfter(edit(at, { url: 'https://app.uniswap.org:8443' }))).toContain('"domains" must have the host of "url"');
  expect(faultsAfter(edit(at, { domains: ['app.uniswap.org', 'app.aave.com'] }))).toContain('dapps/aave.json has the domain app.aave.com too');
  expect(faultsAfter(edit(at, { oldDomains: ['app.uniswap.org'] }))).toContain('has the domain app.uniswap.org too');
  expect(faultsAfter(edit(at, { networks: ['base'] }))).toContain('there is no network "base"');
  expect(faultsAfter(edit(at, { category: 'dex' }))).toContain('"category" must be');
  expect(faultsAfter((dir) => rmSync(join(dir, 'dapps/uniswap.svg')))).toContain('there is no icon');
});

test('a dapp that moved is a fault, and one that refuses the visit is not', async () => {
  const dapp = { id: 'one', url: 'https://one.example', domains: ['one.example'] } as Dapp;
  const answer = (url: string, status = 200) => async () => ({ url, status, ok: status < 400 });
  expect(await visit(dapp, answer('https://one.example/swap'))).toEqual({ dapp });
  expect((await visit(dapp, answer('https://two.example/'))).fault).toContain('now leads to two.example');
  expect((await visit(dapp, answer('https://one.example/', 403))).fault).toBeUndefined();
  expect((await visit(dapp, answer('https://one.example/', 403))).note).toContain('answered 403');
  expect((await visit(dapp, () => Promise.reject(new Error('no answer')))).note).toContain('no answer');
});

test('a group has a file, an icon and two tokens, and no test token', () => {
  expect(faultsAfter(edit(`${USDC}.json`, { group: 'usdcoin' }))).toContain('there is no group "usdcoin"');
  expect(faultsAfter(edit('tokens/sepolia/eth.json', { group: 'ether' }))).toContain('a test token has no value');
  expect(faultsAfter(edit('tokens/bnb/bnb.json', { group: 'ether' }))).toContain('groups/bnb.json: a group needs two');
  expect(faultsAfter((dir) => rmSync(join(dir, 'groups/dai.svg')))).toContain('groups/dai.json: there is no icon');
});

test('a file has the known fields only, each once, and no hidden characters', () => {
  expect(faultsAfter(edit(`${USDC}.json`, { verified: true }))).toContain('"verified" is not a field');
  expect(faultsAfter(edit(`${USDC}.json`, { symbol: 'USDC\u200b' }))).toContain('"symbol" must be');
  expect(faultsAfter(edit(`${USDC}.json`, { decimals: '6' }))).toContain('"decimals" must be');
  expect(faultsAfter(edit(`${USDC}.json`, { website: 'javascript:alert(1)' }))).toContain('"website" must be');
  expect(faultsAfter(edit(`${USDC}.json`, { by: undefined }))).toContain('needs "by"');
  expect(faultsAfter((dir) => writeFileSync(join(dir, `${USDC}.json`), readFileSync(join(dir, `${USDC}.json`), 'utf8').replace('{', '{\n  "symbol": "ETH",')))).toContain('each field once');
  expect(faultsAfter((dir) => writeFileSync(join(dir, `${USDC}.json`), 'null'))).toContain('is not a JSON object');
});

test('an icon is a drawing only', () => {
  const svg = (inside: string, attributes = '') => `<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"${attributes}>${inside}</svg>`;
  expect(iconFaults(svg('<path d="M0 0h24v24H0z" fill="url(#a)"/>'))).toEqual([]);
  for (const bad of [
    svg('<script>alert(1)</script>'),
    svg('<path d="M0 0"/>', ' onload="alert(1)"'),
    svg('<image href="https://example.com/a.png"/>'),
    svg('<foreignObject><p>USDC</p></foreignObject>'),
    svg('<text>USDC</text>'),
    svg('<style>@import "https://example.com/a.css";</style>'),
    svg('<path fill="url(https://example.com/a#b)"/>'),
    svg("<path onclick='alert(1)' d=\"M0 0\"/>"),
    svg('<!-- text -->'),
    `<!DOCTYPE svg [<!ENTITY a "b">]>${svg('')}`,
    '<svg viewBox="0 0 24 12"></svg>',
    svg(`<path d="${'M0 0'.repeat(6_000)}"/>`),
  ]) expect(iconFaults(bad), bad.slice(0, 120)).not.toEqual([]);
  expect(faultsAfter((dir) => writeFileSync(join(dir, 'tokens/ethereum/other.svg'), svg('')))).toContain('no file uses this icon');
});

const word = (n: number) => n.toString(16).padStart(64, '0');
const string = (s: string) => `0x${word(32)}${word(Buffer.byteLength(s))}${Buffer.from(s).toString('hex').padEnd(64, '0')}`;
const bytes32 = (s: string) => `0x${Buffer.from(s).toString('hex').padEnd(64, '0')}`;

test('a token is compared with its contract', async () => {
  expect(decodeText(string('USD₮0'))).toBe('USD₮0');
  expect(decodeText(bytes32('MKR'))).toBe('MKR');
  const token = { id: 'ethereum/usdc.e', chainId: 1, address: '0x01', symbol: 'USDC.e', name: 'USD Coin', decimals: 6, kind: 'bridged' } as Token;
  const contract = (symbol: string, decimals: number) => async (_: string, params: unknown[]) => ((params[0] as { data: string }).data === '0x313ce567' ? `0x${word(decimals)}` : string(symbol));
  expect(await tokenFaults({ ...token, onchainSymbol: 'USDC' }, contract('USDC', 6))).toEqual([]);
  expect((await tokenFaults(token, contract('USDC', 6))).join()).toContain('the contract\'s symbol is "USDC"');
  expect((await tokenFaults({ ...token, symbol: 'USDC' }, contract('USDC', 18))).join()).toContain('the contract says 18');
  expect((await tokenFaults(token, async () => '0x')).join()).toContain('there is no token');
  expect((await tokenFaults(token, () => Promise.reject(new Error('no answer')))).join()).toContain('could not be checked');
});
