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
