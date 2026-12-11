use aiken/interval
use cardano/address.{VerificationKey, from_script}
use cardano/assets.{from_lovelace}
use cardano/transaction.{
  InlineDatum, Input, Output, OutputReference, Transaction, placeholder,
}
use contracts_library/vesting/linear.{validate_cancel, validate_claim}
use contracts_library/vesting/types.{
  Cancel, Claim, VestedAsset, VestingDatum, VestingRedeemer,
}

// VestVault — team/DAO linear vesting for ADA and native tokens.
//
// Thin validator wrapper over the ContractsLibrary linear-vesting predicates
// (`contracts_library/vesting/linear`): all schedule arithmetic, remainder
// preservation and anti-double-satisfaction logic lives in the library; this
// validator only dispatches on the redeemer.
//
// - `Claim`: the beneficiary withdraws up to the amount vested by the
//   transaction's validity lower bound; the unvested remainder must stay
//   locked in a continuing output with the same datum (partial claims).
// - `Cancel`: after `recovery_time` (strictly after `end_time`) the locker
//   recovers whatever remains.
validator vest_vault {
  spend(
    datum: Option<VestingDatum>,
    redeemer: VestingRedeemer,
    own_ref: OutputReference,
    tx: Transaction,
  ) {
    expect Some(datum) = datum
    expect Some(own_input) =
      tx.inputs
        |> find_input(own_ref)
    when redeemer is {
      Claim -> validate_claim(datum, own_input.output, tx)
      Cancel -> validate_cancel(datum, tx)
    }
  }

  else(_) {
    fail
  }
}

fn find_input(inputs: List<Input>, ref: OutputReference) -> Option<Input> {
  when inputs is {
    [] -> None
    [head, ..tail] ->
      if head.output_reference == ref {
        Some(head)
      } else {
        find_input(tail, ref)
      }
  }
}

// --------------------------------- TESTS --------------------------------------
// Own validator tests (in addition to the library's predicate tests):
// schedule = 100 lovelace vesting linearly over [1000, 2000] POSIX ms,
// locker recovery after 3000.

const own_script = #"99999999999999999999999999999999999999999999999999999999"

const beneficiary_key =
  #"11111111111111111111111111111111111111111111111111111111"

const locker_key = #"44444444444444444444444444444444444444444444444444444444"

const tx_id =
  #"0000000000000000000000000000000000000000000000000000000000000000"

fn test_datum() -> VestingDatum {
  VestingDatum {
    beneficiary: VerificationKey(beneficiary_key),
    locker: VerificationKey(locker_key),
    vesting: [VestedAsset { policy: "", name: "", total: 100 }],
    start_time: 1000,
    end_time: 2000,
    recovery_time: 3000,
  }
}

fn vesting_input(lovelace: Int) -> Input {
  Input {
    output_reference: OutputReference {
      transaction_id: tx_id,
      output_index: 0,
    },
    output: Output {
      address: from_script(own_script),
      value: from_lovelace(lovelace),
      datum: InlineDatum(test_datum()),
      reference_script: None,
    },
  }
}

fn continuation(lovelace: Int) -> Output {
  Output {
    address: from_script(own_script),
    value: from_lovelace(lovelace),
    datum: InlineDatum(test_datum()),
    reference_script: None,
  }
}

fn spend_tx(
  now: Int,
  outputs: List<Output>,
  signatories: List<ByteArray>,
) -> Transaction {
  Transaction {
    ..placeholder,
    inputs: [vesting_input(100)],
    outputs,
    validity_range: interval.after(now),
    extra_signatories: signatories,
  }
}

fn run(redeemer: VestingRedeemer, tx: Transaction) -> Bool {
  vest_vault.spend(
    Some(test_datum()),
    redeemer,
    OutputReference { transaction_id: tx_id, output_index: 0 },
    tx,
  )
}

// Half-way through the schedule 50 of 100 has vested: claiming 50 and
// leaving the required remainder of 50 locked succeeds (partial claim).
test partial_claim_mid_schedule() {
  run(Claim, spend_tx(1500, [continuation(50)], [beneficiary_key]))
}

// Claiming more than vested (leaving only 40 of the required 50) fails.
test fail_claim_more_than_vested() fail {
  run(Claim, spend_tx(1500, [continuation(40)], [beneficiary_key]))
}

// Before the schedule starts nothing has vested: the full 100 must remain.
test fail_claim_before_start() fail {
  run(Claim, spend_tx(500, [continuation(99)], [beneficiary_key]))
}

// After end_time the whole bundle may be taken with no continuation.
test full_claim_after_end() {
  run(Claim, spend_tx(2000, [], [beneficiary_key]))
}

// Only the beneficiary may claim.
test fail_claim_wrong_signer() fail {
  run(Claim, spend_tx(1500, [continuation(50)], [locker_key]))
}

// The locker cannot cancel before recovery_time.
test fail_cancel_before_recovery() fail {
  run(Cancel, spend_tx(2500, [], [locker_key]))
}

// After recovery_time the locker recovers the remainder.
test cancel_after_recovery() {
  run(Cancel, spend_tx(3001, [], [locker_key]))
}

// Only the locker may cancel, even after recovery_time.
test fail_cancel_wrong_signer() fail {
  run(Cancel, spend_tx(3001, [], [beneficiary_key]))
}
