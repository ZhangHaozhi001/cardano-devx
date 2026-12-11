# VestVault specification

## Actors
- **Locker** — team/DAO treasury that funds a vesting schedule and may
  recover the remainder after `recoveryTime`.
- **Beneficiary** — recipient who claims vested amounts.

## Assets
A bundle of ADA and/or native tokens, listed in the datum with original
totals, strictly sorted by (policy, name), ADA first.

## Validator
ContractsLibrary linear vesting (deployed script) and our wrapper
`vest_vault` over the same predicates (`contracts_library/vesting/linear`).

Datum (inline, immutable): beneficiary credential, locker credential,
vesting bundle, `startTime < endTime < recoveryTime` (POSIX ms).

Redeemers: `Claim` (constructor 0), `Cancel` (constructor 1).

## Transactions
- **Lock**: pay the bundle to the script address with the inline datum.
  Builder rejects malformed schedules/bundles and under-funded value.
- **Claim**: beneficiary signs; validity lower bound is `now`. Vested per
  asset = `total * (now - start) / (end - start)` floored, clamped to
  `[0, total]`. Before `endTime`, continuing outputs (same address + datum,
  at least as many as shared inputs) must each hold the full remainder.
- **Cancel**: locker signs with validity entirely after `recoveryTime`;
  remainder returns to the locker, no continuation.

## Invariants
1. Never releases more than vested at `now` (floor rounding).
2. Remainder cannot be swept early via merge/double-satisfaction.
3. Locker cannot recover before `recoveryTime`, and recovery is strictly
   after `endTime`, so unvested funds cannot be clawed back early.
4. Malformed datum (bad schedule/bundle) cannot be claimed; a valid-schedule
   bundle remains locker-recoverable after recovery.

## Threat model

Adversaries: a beneficiary trying to extract unvested funds; a locker trying
to claw back early; a third party griefing positions; a careless locker
creating an unclaimable schedule.

| Attack | Defence | Test |
|---|---|---|
| Claim more than vested | floored `vested_quantity`, remainder must stay locked | `fail_claim_more_than_vested` |
| Claim before start | vested = 0 at/before `startTime` | `fail_claim_before_start`, `fail_claim_at_start_takes_one` |
| Tamper continuation datum (swap beneficiary) | continuation must reproduce address **and** datum verbatim | `fail_claim_tampered_continuation_datum` |
| Merge instances / double-satisfaction | k shared inputs ⇒ k separate full-remainder continuations | `fail_claim_merged_continuation`, `claim_two_instances_two_continuations` |
| Short one asset of a bundle | remainder checked per asset | `fail_claim_multi_asset_token_short` |
| Push junk tokens / reference script into continuation | continuation cleanliness check | `fail_claim_continuation_with_junk_token` |
| Duplicate asset in bundle | strictly-sorted bundle re-checked on-chain | `fail_claim_duplicate_asset_bundle` |
| Malformed schedule datum | `start < end < recovery` re-checked; builder rejects at lock | `fail_claim_malformed_schedule`, `fail_cancel_recovery_not_after_end` |
| Locker claws back early | cancel validity entirely after `recoveryTime > endTime` | `fail_cancel_before_recovery` |
| Wrong / absent signer | credential authorization on both paths | `fail_claim_wrong_signer`, `fail_cancel_wrong_signer`, `fail_claim_no_signer`, `fail_cancel_no_signer` |

Residual risks: ContractsLibrary is pre-release and unaudited (pinned
versions; audit before mainnet value). No cliff support — emulate via
`startTime`. A hand-crafted under-funded lock pays out only what it holds;
the builder path rejects under-funding.
