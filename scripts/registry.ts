import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';

/**
 * Reads the registry's files and says what is wrong with them. The wallet shows an icon and a group
 * only for what is here, so a wrong file can make a false token look real.
 */

export type Kind = 'native' | 'wrapped' | 'issued' | 'bridged';
export type Network = { chainId: number; name: string; shortName: string; explorer: string; testnet?: true; description: string; website: string; rpc: string[]; icon: string };
export type Group = { id: string; name: string; symbol: string; description: string; website: string; about: string; icon: string };
export type Token = {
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
export type Registry = { networks: Network[]; groups: Group[]; tokens: Token[] };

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

const NETWORK: Record<string, Rule> = {
  name: { need: true, ...text(40) },
  shortName: { need: true, ...text(20) },
  explorer: { need: true, ...url },
  testnet: { ok: (v) => v === true, is: 'true, or not there' },
  description: { need: true, ...text(280) },
  website: { need: true, ...url },
  rpc: { need: true, ok: (v) => Array.isArray(v) && v.length > 0 && v.every(isUrl), is: 'a list of https addresses' },
};
const GROUP: Record<string, Rule> = {
  name: { need: true, ...text(40) },
  symbol: { need: true, ...text(12) },
  description: { need: true, ...text(280) },
  website: { need: true, ...url },
  about: { need: true, ...text(400) },
};
const TOKEN: Record<string, Rule> = {
  symbol: { need: true, ...text(12) },
  name: { need: true, ...text(64) },
  decimals: { need: true, ok: (v) => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 36, is: 'a whole number from 0 to 36' },
  kind: { need: true, ok: (v) => KINDS.includes(v as Kind), is: `one of ${KINDS.join(', ')}` },
  by: text(40),
  group: { ok: (v) => typeof v === 'string' && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(v), is: 'the ID of a group' },
  description: text(280),
  website: url,
  onchainSymbol: text(32),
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

  const networks: Network[] = [];
  for (const file of list('networks').filter((f) => !f.endsWith('.svg'))) {
    const path = `networks/${file}`;
    if (!/^[1-9]\d*\.json$/.test(file)) {
      faults.push(`${path}: the name must be the chain ID and .json`);
      continue;
    }
    const id = basename(file, '.json');
    const own = icon(`networks/${id}.svg`);
    if (!own) faults.push(`${path}: the network has no icon (networks/${id}.svg)`);
    const o = fields(path, NETWORK);
    if (o) networks.push({ chainId: Number(id), ...o, icon: own ?? '' } as Network);
  }
  networks.sort((a, b) => a.chainId - b.chainId);

  const groups: Group[] = [];
  for (const file of list('groups').filter((f) => !f.endsWith('.svg'))) {
    const path = `groups/${file}`;
    if (!/^[a-z0-9]+(-[a-z0-9]+)*\.json$/.test(file)) {
      faults.push(`${path}: the name must be lower case letters, numbers and hyphens, and .json`);
      continue;
    }
    const id = basename(file, '.json');
    const own = icon(`groups/${id}.svg`);
    if (!own) faults.push(`${path}: the group has no icon (groups/${id}.svg)`);
    const o = fields(path, GROUP);
    if (o) groups.push({ id, ...o, icon: own ?? '' } as Group);
  }

  const tokens: Token[] = [];
  for (const chain of list('tokens')) {
    if (!existsSync(join(root, `networks/${chain}.json`))) {
      faults.push(`tokens/${chain}: there is no networks/${chain}.json`);
      continue;
    }
    const testnet = networks.find((n) => String(n.chainId) === chain)?.testnet;
    for (const file of list(`tokens/${chain}`).filter((f) => !f.endsWith('.svg'))) {
      const path = `tokens/${chain}/${file}`;
      if (!/^(native|0x[0-9a-f]{40})\.json$/.test(file)) {
        faults.push(`${path}: the name must be the contract's address in lower case, or "native", and .json`);
        continue;
      }
      const id = basename(file, '.json');
      const own = icon(`tokens/${chain}/${id}.svg`);
      const o = fields(path, TOKEN) as Omit<Token, 'chainId' | 'address' | 'icon'> | null;
      if (!o) continue;
      if ((o.kind === 'native') !== (id === 'native')) faults.push(`${path}: only native.json has the kind "native"`);
      if ((o.kind === 'issued' || o.kind === 'bridged') !== (o.by !== undefined)) faults.push(`${path}: an issued or a bridged token needs "by", and no other token has it`);
      if (o.group && !existsSync(join(root, `groups/${o.group}.json`))) faults.push(`${path}: there is no group "${o.group}"`);
      if (o.group && testnet) faults.push(`${path}: a test token has no value, so it cannot be in a group`);
      if (o.onchainSymbol === o.symbol) faults.push(`${path}: "onchainSymbol" is only for a symbol that differs from the contract's`);
      tokens.push({ chainId: Number(chain), address: id === 'native' ? null : id, ...o, ...(own && { icon: own }) });
    }
  }
  tokens.sort((a, b) => a.chainId - b.chainId || (a.address ?? '').localeCompare(b.address ?? ''));

  for (const g of groups) if (tokens.filter((t) => t.group === g.id).length < 2) faults.push(`groups/${g.id}.json: a group needs two tokens or more`);
  for (const n of networks) if (!tokens.some((t) => t.chainId === n.chainId && !t.address)) faults.push(`networks/${n.chainId}.json: there is no tokens/${n.chainId}/native.json`);
  for (const dir of ['networks', 'groups', ...list('tokens').map((c) => `tokens/${c}`)]) for (const f of list(dir)) if (f.endsWith('.svg') && !seen.has(`${dir}/${f}`)) faults.push(`${dir}/${f}: no file uses this icon`);
  return { registry: { networks, groups, tokens }, faults };
};
