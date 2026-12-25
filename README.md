# Ender Registry

The tokens that [Ender](https://ender.money) knows: what each contract is, who is behind it, and which tokens are versions of the same asset.

The files here are the source. The Ender wallet carries a copy of one version, so it asks no server what your tokens are.

## The files

```text
networks/<chain ID>.json              a network
networks/<chain ID>.svg               its icon
tokens/<chain ID>/<contract>.json     a token; native.json is the network's own currency
tokens/<chain ID>/<contract>.svg      its icon, if its group's icon does not fit
groups/<id>.json                      a group of tokens
groups/<id>.svg                       its icon
```

The file's name is the token's identity. A contract is in lower case, so one token can only be here once.

### Token

| Field | | |
|---|---|---|
| `symbol`, `name` | required | What people read |
| `decimals` | required | As the contract says |
| `kind` | required | `native`: the network's own currency. `wrapped`: that currency as a token, made and undone by the contract itself. `issued`: made on this network by its issuer. `bridged`: stands for a token of another network |
| `by` | for `issued` and `bridged` | The issuer, or who runs the bridge |
| `group` | optional | The ID of a group |
| `description`, `website` | optional | For a token with no group. A token in a group has the group's |
| `onchainSymbol` | if it differs | The contract's own symbol, if `symbol` is not the same. Bridged USDC calls itself "USDC"; here it is "USDC.e" |

### Group

`name`, `symbol`, `description`, `website` and `about`, all required. `description` says what the asset is. `about` says how its versions differ, and who each one depends on.

The wallet shows a group as one row and adds up the amounts, so:

- **Every token in a group is meant to be worth the same.** Wrapped ether is in `ether`. Staked ether is not: its price moves away.
- **A group changes what you see, and nothing else.** A payment always names one token on one network.
- **Test tokens have no group.** They have no value.

A token does not need a group.

### Network

`name`, `shortName`, `description`, `website`, `explorer` and `rpc`, all required, and `testnet` for a test network. The checks read the contracts through `rpc`.

## Add or change a token

1. Add the file, and an icon if the token has no group.
2. Run `bun run check`. It compares the token with its contract. `bun test` tests the checks.
3. Open a pull request, and say where the contract's address comes from: a page of the issuer or the bridge.

The checks need [Bun](https://bun.sh) and nothing else. An icon is an SVG with a square `viewBox` that fills the whole square (the wallet cuts it to a circle), with shapes only.

A place in this registry says what a token is. It is not advice to buy it, and not a promise that it is safe.

## Use the data

`bun run build` writes `dist/v1/registry.json`, one file with everything, and the icons beside it.

## Licence

[MIT](LICENSE). The icons are from others: see [THIRD-PARTY.md](THIRD-PARTY.md).
