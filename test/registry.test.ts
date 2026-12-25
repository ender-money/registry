import { afterEach, expect, test } from 'bun:test';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { decodeText, tokenFaults } from '../scripts/chain';
import { iconFaults, read, type Token } from '../scripts/registry';

const ROOT = join(import.meta.dir, '..');
const USDC = 'tokens/1/0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48';
const made: string[] = [];
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true });
});
/** The faults of a copy of the registry with one change. */
const faultsAfter = (change: (dir: string) => void): string => {
  const dir = mkdtempSync(join(tmpdir(), 'registry-'));
  made.push(dir);
  for (const part of ['tokens', 'groups', 'networks']) cpSync(join(ROOT, part), join(dir, part), { recursive: true });
  change(dir);
  return read(dir).faults.join('\n');
};
const put = (path: string, o: object) => (dir: string) => writeFileSync(join(dir, path), `${JSON.stringify(o, null, 2)}\n`);
const edit = (path: string, o: object) => (dir: string) => put(path, { ...(JSON.parse(readFileSync(join(dir, path), 'utf8')) as object), ...o })(dir);
const FAKE = { symbol: 'USDC', name: 'USD Coin', decimals: 6, kind: 'issued', by: 'Circle', group: 'usd-coin' };

test('the registry has no faults', () => {
  expect(read(ROOT).faults).toEqual([]);
});

test('each file is one token of one network', () => {
  const upper = 'tokens/1/0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48.json';
  expect(faultsAfter(put(upper, FAKE))).toContain('lower case');
  expect(faultsAfter(put('tokens/1/usdc.json', FAKE))).toContain('lower case');
  expect(faultsAfter(edit('tokens/1/native.json', { kind: 'issued', by: 'Circle' }))).toContain('only native.json');
  expect(faultsAfter((dir) => rmSync(join(dir, 'tokens/1/native.json')))).toContain('there is no tokens/1/native.json');
  expect(faultsAfter((dir) => rmSync(join(dir, 'networks/1.json')))).toContain('there is no networks/1.json');
  expect(faultsAfter((dir) => rmSync(join(dir, 'networks/1.svg')))).toContain('the network has no icon');
  expect(faultsAfter(edit('networks/1.json', { description: undefined }))).toContain('"description" must be');
  expect(faultsAfter(edit('groups/dai.json', { about: '' }))).toContain('"about" must be');
});

test('a group has a file, an icon and two tokens, and no test token', () => {
  expect(faultsAfter(edit(`${USDC}.json`, { group: 'usdcoin' }))).toContain('there is no group "usdcoin"');
  expect(faultsAfter(edit('tokens/11155111/native.json', { group: 'ether' }))).toContain('a test token has no value');
  expect(faultsAfter(edit('tokens/56/native.json', { group: 'ether' }))).toContain('groups/bnb.json: a group needs two');
  expect(faultsAfter((dir) => rmSync(join(dir, 'groups/dai.svg')))).toContain('the group has no icon');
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
  expect(faultsAfter((dir) => writeFileSync(join(dir, 'tokens/1/0x01.svg'), svg('')))).toContain('no file uses this icon');
});

const word = (n: number) => n.toString(16).padStart(64, '0');
const string = (s: string) => `0x${word(32)}${word(Buffer.byteLength(s))}${Buffer.from(s).toString('hex').padEnd(64, '0')}`;
const bytes32 = (s: string) => `0x${Buffer.from(s).toString('hex').padEnd(64, '0')}`;

test('a token is compared with its contract', async () => {
  expect(decodeText(string('USD₮0'))).toBe('USD₮0');
  expect(decodeText(bytes32('MKR'))).toBe('MKR');
  const token = { chainId: 1, address: '0x01', symbol: 'USDC.e', name: 'USD Coin', decimals: 6, kind: 'bridged' } as Token;
  const contract = (symbol: string, decimals: number) => async (_: string, params: unknown[]) => ((params[0] as { data: string }).data === '0x313ce567' ? `0x${word(decimals)}` : string(symbol));
  expect(await tokenFaults({ ...token, onchainSymbol: 'USDC' }, contract('USDC', 6))).toEqual([]);
  expect((await tokenFaults(token, contract('USDC', 6))).join()).toContain('the contract\'s symbol is "USDC"');
  expect((await tokenFaults({ ...token, symbol: 'USDC' }, contract('USDC', 18))).join()).toContain('the contract says 18');
  expect((await tokenFaults(token, async () => '0x')).join()).toContain('there is no token');
  expect((await tokenFaults(token, () => Promise.reject(new Error('no answer')))).join()).toContain('could not be checked');
});
