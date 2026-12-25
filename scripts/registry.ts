import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';

/**
 * Reads `data/` and says what is wrong with it. The wallet shows an icon, a group and a name only for
 * what is here, so a wrong file can make a false token or a false site look real.
 */

export type Kind = 'native' | 'wrapped' | 'issued' | 'bridged';
export type Category = 'swap' | 'lend' | 'stake' | 'earn' | 'bridge' | 'trade' | 'tools';
export type Network = { id: string; chainId: number; name: string; shortName: string; explorer: string; testnet?: true; description: string; website: string; rpc: string[]; icon: string };
export type Group = { id: string; name: string; symbol: string; description: string; website: string; about: string; icon: string };
export type Token = {
  /** Its network and its file, e.g. `arbitrum/usdc.e`. */
  id: string;
  chainId: number;
  /** Lower case. `null`: the network's own currency. */
  address: string | null;
  symbol: string;
  name: string;
  decimals: number;
  kind: Kind;
  by?: string;
  group?: string;
  description?: string;
  website?: string;
  onchainSymbol?: string;
  /** Its own icon. A token with none has its group's. */
  icon?: string;
};
export type Dapp = {
  /** Stays the same when the name or the domain changes. */
  id: string;
  name: string;
  category: Category;
  description: string;
  /** The page that opens the dapp. */
  url: string;
  /** Each full host that it runs on now. */
  domains: string[];
  /** Hosts that it left. Never trust one: its next owner can be anyone. */
  oldDomains?: string[];
  chainIds: number[];
  icon: string;
};
export type Registry = { networks: Network[]; groups: Group[]; tokens: Token[]; dapps: Dapp[] };

type Rule = { need?: true; ok: (v: unknown) => boolean; is: string };
// Control, zero-width, filler and direction characters: a name with them can show as another token's.
const HIDDEN = /[\u0000-\u001f\u007f-\u009f\u00ad\u034f\u061c\u115f-\u1160\u17b4-\u17b5\u180e\u200b-\u200f\u2028-\u202e\u2060-\u2069\u3164\ufeff\uffa0]/;
const text = (max: number) => ({ ok: (v: unknown) => typeof v === 'string' && v.length > 0 && v.length <= max && v === v.trim() && !HIDDEN.test(v), is: `text of 1 to ${max} characters, with no hidden characters` });
const isUrl = (v: unknown): boolean => {
  try {
    const u = new URL(v as string);
    return typeof v === 'string' && u.protocol === 'https:' && !u.username && !u.password && !HIDDEN.test(v) && !/\s/.test(v);
  } catch {
    return false;
  }
};
const url = { ok: isUrl, is: 'an https address' };
const KINDS: Kind[] = ['native', 'wrapped', 'issued', 'bridged'];
const CATEGORIES: Category[] = ['swap', 'lend', 'stake', 'earn', 'bridge', 'trade', 'tools'];
const ID = '[a-z0-9]+(?:-[a-z0-9]+)*';
const isId = (v: unknown): boolean => typeof v === 'string' && new RegExp(`^${ID}$`).test(v);
// A full host: no "*", no port, and no "xn--", which can look like another name.
const isHost = (v: unknown): boolean => typeof v === 'string' && v.length <= 253 && /^(?:[a-z0-9]+(?:-[a-z0-9]+)*\.)+[a-z]{2,}$/.test(v);
const listOf = (ok: (v: unknown) => boolean, is: string) => ({ ok: (v: unknown) => Array.isArray(v) && v.length > 0 && v.every(ok) && new Set(v).size === v.length, is: `a list of ${is}, each once` });

const NETWORK: Record<string, Rule> = {
  chainId: { need: true, ok: (v) => Number.isSafeInteger(v) && (v as number) > 0, is: 'the chain ID' },
  name: { need: true, ...text(40) },
  shortName: { need: true, ...text(20) },
  explorer: { need: true, ...url },
  testnet: { ok: (v) => v === true, is: 'true, or not there' },
  description: { need: true, ...text(280) },
  website: { need: true, ...url },
  rpc: { need: true, ...listOf(isUrl, 'https addresses') },
};
const GROUP: Record<string, Rule> = {
  name: { need: true, ...text(40) },
  symbol: { need: true, ...text(12) },
  description: { need: true, ...text(280) },
  website: { need: true, ...url },
  about: { need: true, ...text(400) },
};
const TOKEN: Record<string, Rule> = {
  address: { ok: (v) => typeof v === 'string' && /^0x[0-9a-f]{40}$/.test(v), is: "the contract's address, in lower case" },
  symbol: { need: true, ...text(12) },
  name: { need: true, ...text(64) },
  decimals: { need: true, ok: (v) => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 36, is: 'a whole number from 0 to 36' },
  kind: { need: true, ok: (v) => KINDS.includes(v as Kind), is: `one of ${KINDS.join(', ')}` },
  by: text(40),
  group: { ok: isId, is: 'the ID of a group' },
  description: text(280),
  website: url,
  onchainSymbol: text(32),
};
const DAPP: Record<string, Rule> = {
  name: { need: true, ...text(40) },
  category: { need: true, ok: (v) => CATEGORIES.includes(v as Category), is: `one of ${CATEGORIES.join(', ')}` },
  description: { need: true, ...text(280) },
  url: { need: true, ...url },
  domains: { need: true, ...listOf(isHost, 'full hosts, in lower case') },
  oldDomains: listOf(isHost, 'full hosts, in lower case'),
  networks: { need: true, ...listOf(isId, 'networks') },
};

/** An icon is a drawing only: no script, no link, no text, no file from elsewhere. */
const SHAPES = new Set(['svg', 'g', 'defs', 'clipPath', 'mask', 'linearGradient', 'radialGradient', 'stop', 'path', 'rect', 'circle', 'ellipse', 'polygon', 'polyline', 'line']);
const LOOKS = new Set(
  ('xmlns width height viewBox id d x y x1 y1 x2 y2 cx cy r rx ry fx fy points offset transform opacity fill fill-rule fill-opacity clip-rule clip-path mask maskUnits ' +
    'stroke stroke-width stroke-linecap stroke-linejoin stroke-miterlimit stroke-opacity stop-color stop-opacity gradientUnits gradientTransform').split(' '),
);
export const iconFaults = (svg: string): string[] => {
  const faults: string[] = [];
  if (Buffer.byteLength(svg) > 20_000) faults.push('is larger than 20 KB');
  // The whole file must be tags and space, so nothing can hide between them.
  const tag = /<(\/?)([A-Za-z]+)((?:\s+[A-Za-z][A-Za-z0-9-]*="[^"<>&]*")*)\s*(\/?)>/g;
  if (svg.replace(tag, '').trim()) faults.push('has something that is not a plain SVG tag');
  const box = /^\s*<svg\b[^>]*\sviewBox="0 0 (\d+) (\d+)"/.exec(svg);
  if (!box || box[1] !== box[2]) faults.push('must start with <svg> and have a square viewBox from 0 0');
  for (const [, , name, attributes] of svg.matchAll(tag)) {
    if (!SHAPES.has(name!)) faults.push(`has <${name}>, which is not allowed`);
    for (const [, key, value] of attributes!.matchAll(/([A-Za-z][A-Za-z0-9-]*)="([^"]*)"/g)) {
      if (!LOOKS.has(key!)) faults.push(`has the attribute ${key}, which is not allowed`);
      if (key !== 'xmlns' && /url\((?!#[\w-]+\))|:/i.test(value!)) faults.push(`has ${key}="${value}", which can point outside the file`);
    }
  }
  return [...new Set(faults)];
};

/** `root` is the `data` folder. Every path that this gives is from there. */
export const read = (root: string): { registry: Registry; faults: string[] } => {
  const faults: string[] = [];
  const list = (dir: string): string[] => (existsSync(join(root, dir)) ? readdirSync(join(root, dir)).sort() : []);
  const seen = new Set<string>();
  const fields = (path: string, rules: Record<string, Rule>): Record<string, unknown> | null => {
    const raw = readFileSync(join(root, path), 'utf8');
    let o: Record<string, unknown>;
    try {
      o = JSON.parse(raw) as Record<string, unknown>;
      if (typeof o !== 'object' || o === null || Array.isArray(o)) throw new Error();
    } catch {
      faults.push(`${path}: is not a JSON object`);
      return null;
    }
    // One way to write each file. This also catches a field that is there twice: JSON.parse keeps the last one.
    if (raw !== `${JSON.stringify(o, null, 2)}\n`) faults.push(`${path}: must be formatted as JSON.stringify does, with 2 spaces and a new line at the end, and have each field once`);
    const before = faults.length;
    for (const [key, rule] of Object.entries(rules)) {
      if (o[key] === undefined ? rule.need : !rule.ok(o[key])) faults.push(`${path}: "${key}" must be ${rule.is}`);
    }
    for (const key of Object.keys(o)) if (!Object.hasOwn(rules, key)) faults.push(`${path}: "${key}" is not a field`);
    return faults.length === before ? o : null;
  };
  const icon = (path: string): string | undefined => {
    if (!existsSync(join(root, path))) return undefined;
    seen.add(path);
    for (const fault of iconFaults(readFileSync(join(root, path), 'utf8'))) faults.push(`${path}: ${fault}`);
    return path;
  };
  /** The entries of a folder: one JSON file each, with the ID as its name. */
  const entries = (dir: string, rules: Record<string, Rule>, needsIcon: boolean, name = ID) =>
    list(dir).filter((f) => !f.endsWith('.svg')).flatMap((file) => {
      const path = `${dir}/${file}`;
      if (!new RegExp(`^${name}\\.json$`).test(file)) {
        faults.push(`${path}: the name must be lower case letters and numbers, with single hyphens, and .json`);
        return [];
      }
      const id = basename(file, '.json');
      const own = icon(`${dir}/${id}.svg`);
      if (needsIcon && !own) faults.push(`${path}: there is no icon (${dir}/${id}.svg)`);
      const o = fields(path, rules);
      return o ? [{ path, id, o, icon: own }] : [];
    });
  /** Says so when two files claim the same thing. */
  const once = (what: string) => {
    const owner = new Map<string, string>();
    return (key: string | number, path: string) => {
      const first = owner.get(String(key));
      if (first) faults.push(`${path}: ${first} has the ${what} ${key} too`);
      else owner.set(String(key), path);
    };
  };

  const oneChain = once('chain ID');
  const networks = entries('networks', NETWORK, true).map(({ path, id, o, icon }) => {
    oneChain(o.chainId as number, path);
    return { id, ...o, icon: icon ?? '' } as Network;
  });
  networks.sort((a, b) => a.chainId - b.chainId);
  const networkOf = new Map(networks.map((n) => [n.id, n]));

  const groups = entries('groups', GROUP, true).map(({ id, o, icon }) => ({ id, ...o, icon: icon ?? '' }) as Group);

  const tokens: Token[] = [];
  for (const id of list('tokens')) {
    const network = networkOf.get(id);
    if (!network) {
      faults.push(`tokens/${id}: there is no good networks/${id}.json`);
      continue;
    }
    const oneToken = once('address');
    // A symbol can have a dot: usdc.e.json.
    for (const { path, id: file, o, icon } of entries(`tokens/${id}`, TOKEN, false, '[a-z0-9]+(?:[.-][a-z0-9]+)*')) {
      const t = o as Omit<Token, 'id' | 'chainId' | 'icon'>;
      const symbol = t.symbol.toLowerCase();
      // So a second "USDC" on a network cannot be there without a name that shows it.
      if (file !== symbol && !file.startsWith(`${symbol}-`)) faults.push(`${path}: the name must be the symbol in lower case (${symbol}.json), or that and a hyphen and a word if the network has two`);
      if ((t.kind === 'native') !== (t.address === undefined)) faults.push(`${path}: a token needs "address", and only the kind "native" has none`);
      oneToken(t.address ?? 'of its own currency', path);
      if ((t.kind === 'issued' || t.kind === 'bridged') !== (t.by !== undefined)) faults.push(`${path}: an issued or a bridged token needs "by", and no other token has it`);
      if (t.group && !existsSync(join(root, `groups/${t.group}.json`))) faults.push(`${path}: there is no group "${t.group}"`);
      if (t.group && network.testnet) faults.push(`${path}: a test token has no value, so it cannot be in a group`);
      if (t.onchainSymbol === t.symbol) faults.push(`${path}: "onchainSymbol" is only for a symbol that differs from the contract's`);
      tokens.push({ id: `${id}/${file}`, chainId: network.chainId, ...t, address: t.address ?? null, ...(icon && { icon }) });
    }
  }
  tokens.sort((a, b) => a.chainId - b.chainId || (a.address ?? '').localeCompare(b.address ?? ''));

  const oneDapp = once('domain');
  const dapps = entries('dapps', DAPP, true).map(({ path, id, o, icon }) => {
    const { networks: on, ...d } = o as Omit<Dapp, 'id' | 'chainIds' | 'icon'> & { networks: string[] };
    if (!d.domains.includes(new URL(d.url).host)) faults.push(`${path}: "domains" must have the host of "url"`);
    for (const domain of [...d.domains, ...(d.oldDomains ?? [])]) oneDapp(domain, path);
    for (const n of on) if (!networkOf.has(n)) faults.push(`${path}: there is no network "${n}"`);
    return { id, ...d, chainIds: on.flatMap((n) => networkOf.get(n)?.chainId ?? []), icon: icon ?? '' } as Dapp;
  });

  for (const g of groups) if (tokens.filter((t) => t.group === g.id).length < 2) faults.push(`groups/${g.id}.json: a group needs two tokens or more`);
  for (const n of networks) if (!tokens.some((t) => t.chainId === n.chainId && !t.address)) faults.push(`networks/${n.id}.json: no token in tokens/${n.id} has the kind "native"`);
  for (const dir of ['networks', 'groups', 'dapps', ...list('tokens').map((n) => `tokens/${n}`)]) for (const f of list(dir)) if (f.endsWith('.svg') && !seen.has(`${dir}/${f}`)) faults.push(`${dir}/${f}: no file uses this icon`);
  return { registry: { networks, groups, tokens, dapps }, faults };
};
