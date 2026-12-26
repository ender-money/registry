# Ender Registry

What [Ender](https://ender.money) knows about tokens and dapps: what each contract is, who is behind it, which tokens are versions of the same asset, and which domain is a dapp's own.

The files here are the source. The Ender wallet carries a copy of one version, so it asks no server what your tokens are.

## The files

```text
data/                      everything that you can add to or change
  networks/<id>.json       a network, such as networks/arbitrum.json
  tokens/<network>/<contract>.json
                           a token on that network; native.json is its own currency
  groups/<id>.json         tokens that are versions of one asset
  dapps/<id>.json          a dapp
scripts/, test/            the checks and the build
```

An icon is beside its file, with the same name and `.svg`. Networks, groups and dapps need one. A token has its group's icon if it has none of its own, so a token with no group needs one.

### Token

The file's name is the contract's address in lower case, because two contracts on a network can have the same name and symbol. The checks say when two do, so that a reviewer looks at both.

| Field | | |
|---|---|---|
| `symbol`, `name` | required | What people read |
| `decimals` | required | As the contract says |
| `kind` | required | `native`: the network's own currency. `wrapped`: that currency as a token, made and undone by the contract itself. `issued`: made on this network by its issuer. `bridged`: stands for a token of another network |
| `by` | for `issued` and `bridged` | The issuer, or who runs the bridge |
| `group` | optional | The ID of a group |
| `description` | required with no group | What it is. A token in a group has the group's, unless it has its own |
| `website` | optional | The same: its own, or its group's |
| `onchainSymbol` | if it differs | The contract's own symbol, if `symbol` is not the same. Bridged USDC calls itself "USDC"; here it is "USDC.e" |

### Group

`name`, `symbol`, `description`, `website` and `about`, all required. `description` says what the asset is. `about` says how its versions differ, and who each one depends on.

The wallet shows a group as one row and adds up the amounts, so:

- **Every token in a group is meant to be worth the same.** Wrapped ether is in `ether`. Staked ether is not: its price moves away.
- **A group changes what you see, and nothing else.** A payment always names one token on one network.
- **Test tokens have no group.** They have no value.

A token does not need a group.

On some networks, the currency has a contract address too: USDC on Arc, USDT0 on Stable and CELO on Celo. It is the same money as `native.json`, so do not add that address: a wallet would count it twice.

### Network

`chainId`, `name`, `shortName`, `description`, `website`, `explorer` and `rpc`, all required, and `testnet` for a test network. The checks read the contracts through `rpc`.

The first list (2026-12-26) has the networks with $5 million or more in their apps, by [DefiLlama](https://defillama.com/chains), that answer, that have announced no end that we know of, and that have an icon we can use. A network here is not always one that the Ender wallet works with.

### Dapp

| Field | | |
|---|---|---|
| `name`, `description` | required | What people read |
| `category` | required | `swap`, `lend`, `stake`, `earn`, `bridge`, `trade` or `tools` |
| `url` | required | The page that opens the dapp |
| `domains` | required | Each full host that it runs on now. `uniswap.org` does not stand for `app.uniswap.org` |
| `oldDomains` | optional | Hosts that it left |
| `networks` | required | The networks here that it works on. It can work on others too |

- **The file's name is the dapp's ID, and it never changes**, not even when the dapp gets a new name or domain. It is never given to another dapp.
- **Never trust an old domain.** It says that the dapp moved. Its next owner can be anyone.
- A domain can be in one dapp only.

## Add or change a token

1. Add the file, and an icon if the token has no group or has a logo of its own.
2. Run `bun run check`. It compares the token with its contract. `bun test` tests the checks.
3. Open a pull request, and say where the contract's address comes from: a page of the issuer or the bridge.

## Add or change a dapp

1. Add the file and an icon.
2. Run `bun run check:files` and `bun run check:dapps`. The second opens each dapp and says if it now leads to another domain.
3. Open a pull request, and say where the dapp itself names its domain. For a move, link to where it says that it moved: a redirect alone can also mean that someone took the domain.

The checks need [Bun](https://bun.sh) and nothing else. An icon is an SVG with a square `viewBox` that fills the whole square (the wallet cuts it to a circle), with shapes only.

A place in this registry says what a token or a dapp is. It is not advice to use it, and not a promise that it is safe.

## Use the data

`bun run build` writes `dist/v1/registry.json`, one file with everything, and the icons beside it.

## Licence

[MIT](LICENSE). The icons are from others: see [THIRD-PARTY.md](THIRD-PARTY.md).
