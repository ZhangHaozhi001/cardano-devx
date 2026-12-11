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

**Pitch:** see [`PITCH.pdf`](PITCH.pdf) in this repository (business case, pricing sketch, mainnet roadmap).

![VestVault dashboard](frontend/screenshot.png)

## Why VestVault / how it differs

Most vesting demos are a single-asset cliff lock with an all-or-nothing
withdraw. VestVault is built as a product a DAO treasury could actually run:

| | Typical hackathon vesting | VestVault |
|---|---|---|
| Assets | ADA only | ADA + native-token **bundle** in one schedule |
| Claims | all-or-nothing at end | **partial claims**; unvested remainder stays locked under the same datum |
| Locker exit | none, or admin claw-back | recovery only **strictly after** schedule end — unvested funds can never be clawed back early |
| Double-spend safety | aggregate remainder check | per-instance continuation count pinned (anti-merge / anti-double-satisfaction), junk-token-free continuations |
| Trust | custom unaudited logic | ContractsLibrary predicates + own wrapper validator with 21 own tests (28 checks total) |
| UX | tx hashes | live dashboard: claimable-now per asset, status, next milestone, schedule calculator |

## Architecture

```mermaid
flowchart LR
  L[Locker] -->|lockParts| S[(Vesting script UTxO<br/>inline datum: bundle + schedule)]
  S -->|claimParts, beneficiary signs| B[Beneficiary<br/>vested portion]
  S -->|continuing output<br/>same datum, full remainder| S
  S -->|cancelParts after recoveryTime<br/>locker signs| L
  F[Frontend dashboard] -->|Koios read| S
```

## Judging map

- **Technical execution** — Aiken wrapper validator over library predicates,
  MeshJS bindings, Yaci devnet e2e, preprod deployment script; 28 on-chain
  checks + 24 off-chain tests green.
- **Innovation** — bundle vesting with partial claims and pinned-instance
  continuations as a DAO-treasury product, not a cliff demo.
- **Completion** — one-command frontend vs preprod, calculator, sample
  preview, spec + threat model, `.env.example`, bring-your-own provider.
- **Security** — see Security notes below and `spec/vestvault.md`.
- **cardano-init + ContractsLibrary** — first commit is the generated
  scaffold; deployed contract and tx builders are the library's.

## Deployed (preprod)

| Item | Value |
|---|---|
| Vesting script address (preprod) | `addr_test1wq3dukum8kmu960hemu584wg5mnxwxf3zsege9nkya4ghvg0mmkaq` |
| Vesting script address (mainnet) | `addr1wy3dukum8kmu960hemu584wg5mnxwxf3zsege9nkya4ghvg5n02j9` |
| Our wrapper validator script hash | `24aca801682b5b5fbd08a0eefe682aa04f4101f29001207ae408fc03` |
| Our wrapper validator address (preprod) | `addr_test1wqj2e2qpdq44khaapzswalng92sy7sgp72gqzgr6usy0cqc6n9tus` |
| Gift-card mint policy id (scaffold example) | see `blueprint/plutus.json` (`giftcard.gift_card.mint`) |
| Preprod lock tx (5 ADA, 1-hour schedule) | [`fcf90b35c47de3c99b5684e770a48932bb599e6c29f8afa57289f638ed33c735`](https://preprod.cardanoscan.io/transaction/fcf90b35c47de3c99b5684e770a48932bb599e6c29f8afa57289f638ed33c735) |
| Preprod partial-claim tx | [`79f95f5471653217a90f96e8237711f3b7b8afd1d59e0e8718d660d0972586a2`](https://preprod.cardanoscan.io/transaction/79f95f5471653217a90f96e8237711f3b7b8afd1d59e0e8718d660d0972586a2) |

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
# no `just`? python3 -m http.server 8090 --directory frontend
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

Threat model and invariants are specified in `spec/vestvault.md`. In short:

- **Datum is untrusted**: schedule and bundle well-formedness (strictly
  sorted, no duplicate assets) are re-checked on-chain on every claim;
  malformed schedules can neither be claimed nor cancelled, so the lock
  builder rejects them up front.
- **No over-release**: vested amounts are floored and read from the
  transaction validity lower bound, so inclusion time can only vest more.
- **Anti-merge / anti-double-satisfaction**: spending k instances that share
  address+datum requires k separate continuations, each holding the full
  remainder and carrying no junk tokens or reference script. A continuation
  with a tampered datum does not count.
- **No early claw-back**: cancel requires validity entirely after
  `recoveryTime`, which must be strictly after `endTime`.
- **Authorization**: beneficiary/locker credentials (key or script) must be
  satisfied via signatories or withdrawals; wrong/no signer fails.
- Covered by tests: over-claim, pre-start claim, tampered continuation
  datum, merged continuation, multi-asset shorting, junk-token
  continuation, duplicate-asset bundle, malformed schedule, boundary
  instants, wrong/no signer on both paths.

### Known limitations (honest list)

- Pure linear vesting, **no cliff** (library design); a cliff is emulated by
  setting `startTime` to the cliff date.
- ContractsLibrary is pre-release (v0.2.0) and unaudited; versions are pinned
  (`contracts-library-aiken` v0.1.0 + `@contracts-library/meshjs` 0.2.0).
  Mainnet use should wait for an audit.
- The frontend is read-only (dashboard + calculator); lock/claim/cancel are
  built via the MeshJS bindings / demo script, not a CIP-30 wallet flow yet.
- A schedule whose bundle is under-funded at lock time vests against the
  datum totals; the builder rejects under-funded locks, but a hand-crafted
  lock can still create a position that only pays out what it holds.
- **Devnet e2e environment note**: `just test-integration` needs Yaci DevKit
  component downloads (cardano-node / yaci-store / yano, ~550 MB) and free
  ports 3001 / 8090 / 8080 / 10000 / 12798. In the authors' sandboxed CI
  (egress proxy, no direct internet) the component download stalls and
  yaci-cli's port check false-positives on free ports, so the devnet leg
  could not be run green there; on-chain (aiken 28/28) and off-chain
  (vitest 24 passed) legs pass, and the same lock/claim flow is proven
  live on preprod (txs above). On a normal machine:
  `npm i -g @bloxbean/yaci-devkit && just test` runs the full suite.
