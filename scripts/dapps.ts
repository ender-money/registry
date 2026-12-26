import type { Dapp } from './registry';

/** Opens each dapp and says where it leads now. A dapp that moved sends its visitors to its new domain. */
export type Visit = { dapp: Dapp; fault?: string; note?: string };

const AGENT = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36';

export const visit = async (dapp: Dapp, get: (url: string) => Promise<Pick<Response, 'url' | 'ok' | 'status'>>): Promise<Visit> => {
  try {
    const res = await get(dapp.url);
    const { host } = new URL(res.url);
    if (!dapp.domains.includes(host)) return { dapp, fault: `dapps/${dapp.id}.json: ${dapp.url} now leads to ${host}. If the dapp says that it moved, put that in "domains" and the old one in "oldDomains"` };
    // Many sites refuse a visitor that is not a browser, so this is no fault.
    return res.ok ? { dapp } : { dapp, note: `${dapp.id}: ${host} answered ${res.status}. Open it in a browser` };
  } catch (e) {
    return { dapp, note: `${dapp.id}: ${dapp.url} did not answer (${e instanceof Error ? e.message : String(e)}). Open it in a browser` };
  }
};

export const visitAll = (dapps: Dapp[]): Promise<Visit[]> =>
  Promise.all(dapps.map((d) => visit(d, async (url) => {
    const res = await fetch(url, { headers: { 'user-agent': AGENT }, signal: AbortSignal.timeout(20_000) });
    await res.body?.cancel();
    return res;
  })));
