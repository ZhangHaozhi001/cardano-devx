# VestVault — linear vesting for teams & DAOs on Cardano

VestVault locks ADA and native tokens into a linear vesting schedule: a
**locker** (team/DAO treasury) locks a bundle for a **beneficiary**; the
beneficiary claims the vested portion in **partial claims** (the unvested
remainder stays locked in a continuing output under the same datum); after a
**recovery time** strictly after the schedule end, the locker can cancel and
recover whatever remains. No cliff, no custodian, no admin key.

Built for the Cardano DevX Hackathon with
[cardano-init](https://github.com/input-output-hk/cardano-init) (first commit
is the generated scaffold) and
[ContractsLibrary](https://github.com/input-output-hk/contracts-library):
the deployed contract is the library's linear-vesting validator, driven
off-chain by its MeshJS builders (`lockParts` / `claimParts` /
`cancelParts`); the on-chain component also carries our own thin wrapper
validator over the same library predicates with its own test suite.

**Team:** 0xMogul (solo)

## Deployed (preprod)

| Item | Value |
|---|---|
| Vesting script address (preprod) | `addr_test1wq3dukum8kmu960hemu584wg5mnxwxf3zsege9nkya4ghvg0mmkaq` |
| Vesting script address (mainnet) | `addr1wy3dukum8kmu960hemu584wg5mnxwxf3zsege9nkya4ghvg5n02j9` |
| Our wrapper validator script hash | `24aca801682b5b5fbd08a0eefe682aa04f4101f29001207ae408fc03` |
| Our wrapper validator address (preprod) | `addr_test1wqj2e2qpdq44khaapzswalng92sy7sgp72gqzgr6usy0cqc6n9tus` |
| Gift-card mint policy id (scaffold example) | see `blueprint/plutus.json` (`giftcard.gift_card.mint`) |
| Preprod lock tx | _pending faucet funding — see `off-chain/scripts/preprod-deploy.ts`_ |

## Quick start

```bash
just build     # Aiken validators -> blueprint/plutus.json, off-chain TS build
just test      # Aiken checks + off-chain unit tests + Yaci devnet e2e
just frontend  # VestVault dashboard vs preprod (http://localhost:8090)
```

Prerequisites: `just`, Aiken v1.1.24 (`aikup install v1.1.24`), Node ≥ 22,
Yaci DevKit (`npm i -g @bloxbean/yaci-devkit`) for the devnet e2e.

## Frontend (preprod, one command)

```bash
just frontend
```

Serves `frontend/index.html`: live vesting UTxOs at the script address read
from preprod via Koios (keyless by default; bring your own provider with
`?provider=https://…`), schedule progress bars, and a vesting calculator.
See `.env.example` for provider-key configuration.

## How it works

- **Datum** (immutable, inline): beneficiary + locker credentials, the
  vesting bundle (per-asset original totals, ADA first, strictly sorted),
  `startTime`, `endTime`, `recoveryTime` (POSIX ms, `start < end < recovery`).
- **Claim**: beneficiary signs; vested amount is computed from the
  transaction validity lower bound, floored so it never over-releases.
  Before `endTime` a continuing output must hold the full required
  remainder (anti-double-satisfaction / anti-merge in the library logic).
- **Cancel**: locker signs after `recoveryTime`; no continuation required.
- **Off-chain**: `off-chain/src/vesting.ts` wraps the ContractsLibrary
  builders with datum decoding, schedule validation and claimable-amount
  math mirroring the on-chain predicates.
- **Preprod demo**: `off-chain/scripts/preprod-deploy.ts` locks 5 ADA on a
  1-hour schedule and partial-claims it (`status` / `lock` / `claim <ref>`).

## Layout

```
vest-vault/
├── on-chain/    Aiken: gift-card scaffold + validators/vest_vault.ak (wrapper + tests)
├── off-chain/   MeshJS: src/vesting.ts bindings, unit tests, preprod deploy script
├── frontend/    Static preprod dashboard (just frontend)
├── devnet/      Yaci DevKit ephemeral devnet e2e (just test-integration)
├── blueprint/   CIP-57 plutus.json (built by on-chain)
└── spec/        Protocol specification
```

## Security notes

- Schedule/bundle well-formedness is re-checked on-chain (datum is untrusted).
- Lock builder rejects malformed schedules and under-funded bundles, which
  would otherwise be unclaimable.
- ContractsLibrary is pre-release (v0.2.0) and unaudited; versions are pinned
  (`contracts-library-aiken` v0.1.0 + `@contracts-library/meshjs` 0.2.0).
