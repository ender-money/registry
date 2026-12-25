import type { Network, Registry, Token } from './registry';

/** Compares each token with its contract: the decimals must be the same, and so must the symbol, or "onchainSymbol". */

const SYMBOL = '0x95d89b41';
const DECIMALS = '0x313ce567';

/** A string, or a bytes32 (older tokens such as MKR). */
export const decodeText = (hex: string): string => {
  const b = Buffer.from(hex.slice(2), 'hex');
  if (b.length === 32) return b.toString('utf8').replace(/\0+$/, '');
  const at = Number(BigInt(`0x${b.subarray(0, 32).toString('hex') || '0'}`));
  const length = Number(BigInt(`0x${b.subarray(at, at + 32).toString('hex') || '0'}`));
  if (b.length < at + 32 + length) throw new Error('the answer is not text');
  return b.subarray(at + 32, at + 32 + length).toString('utf8');
};

type Call = (method: string, params: unknown[]) => Promise<string>;
const caller = (network: Network): Call => async (method, params) => {
  let last = '';
  // Two rounds: a free RPC can refuse one request and serve the next.
  for (const [i, url] of [...network.rpc, ...network.rpc].entries()) {
    if (i >= network.rpc.length) await new Promise((r) => setTimeout(r, 1_500));
    try {
      const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), signal: AbortSignal.timeout(10_000) });
      const { result, error } = (await res.json()) as { result?: string; error?: { message?: string } };
      if (typeof result === 'string') return result;
      last = `${url}: ${error?.message ?? res.status}`;
    } catch (e) {
      last = `${url}: ${String(e)}`;
    }
  }
  throw new Error(last);
};

export const tokenFaults = async (t: Token, call: Call): Promise<string[]> => {
  const path = `tokens/${t.chainId}/${t.address}.json`;
  try {
    const [symbol, decimals] = await Promise.all([SYMBOL, DECIMALS].map((data) => call('eth_call', [{ to: t.address, data }, 'latest'])));
    if (symbol === '0x' || decimals === '0x') return [`${path}: there is no token at this address`];
    const faults: string[] = [];
    if (BigInt(decimals!) !== BigInt(t.decimals)) faults.push(`${path}: "decimals" is ${t.decimals}, and the contract says ${BigInt(decimals!)}`);
    const real = decodeText(symbol!);
    if (real !== (t.onchainSymbol ?? t.symbol)) faults.push(`${path}: the contract's symbol is ${JSON.stringify(real)}. If the registry's name differs on purpose, put that in "onchainSymbol"`);
    return faults;
  } catch (e) {
    return [`${path}: could not be checked (${e instanceof Error ? e.message : String(e)})`];
  }
};

export const chainFaults = async ({ networks, tokens }: Registry): Promise<string[]> => {
  const each = await Promise.all(
    networks.map(async (n) => {
      const call = caller(n);
      const id = await call('eth_chainId', []).catch((e: Error) => e.message);
      if (Number(id) !== n.chainId) return [`networks/${n.chainId}.json: the RPC does not answer for this network (${id})`];
      const faults: string[] = [];
      // One token at a time on a network: the RPCs are free ones.
      for (const t of tokens) if (t.chainId === n.chainId && t.address) faults.push(...(await tokenFaults(t, call)));
      return faults;
    }),
  );
  return each.flat();
};
