import {
  BuiltTx,
  deserializeDatum,
  NetworkInput,
  TxBuilder,
  TxWallet,
  UTxO,
} from "@meshsdk/core";
import {
  assertValidBundle,
  cancelParts,
  claimParts,
  lockParts,
  requiredRemainder,
  sortVestingBundle,
  vestedQuantity,
  vestingScriptAddress,
  type VestedAsset,
  type VestingDatum,
} from "@contracts-library/meshjs";

import type { GiftCardProvider } from "./contract.js";

// VestVault off-chain bindings: linear vesting for teams/DAOs, built directly
// on the ContractsLibrary linear-vesting contract — the library's precompiled
// validator and its MeshJS transaction builders (`lockParts` / `claimParts` /
// `cancelParts`). The on-chain component carries our own thin wrapper
// validator over the same library predicates (on-chain/validators/
// vest_vault.ak) with its own tests; the deployed instance used by this
// frontend/CLI is the library script below.
//
// A locker locks a bundle of ADA / native tokens with an immutable datum:
// beneficiary + locker credentials, per-asset totals, and the schedule
// [start, end] plus a recovery time strictly after `end`. The beneficiary
// claims linearly-vested amounts in partial claims (the unvested remainder
// stays locked in a continuing output); after `recoveryTime` the locker may
// cancel and recover whatever remains. Times are POSIX milliseconds.

export type { VestedAsset, VestingDatum };
export { requiredRemainder, vestedQuantity, vestingScriptAddress };

/** Per-asset amount claimable at `now` given what is still locked. */
export function claimableAt(
  datum: VestingDatum,
  locked: Map<string, bigint>,
  now: number,
): Map<string, bigint> {
  const remainder = new Map(
    requiredRemainder(datum, now).map((a) => [a.policyId + a.assetName, a.total]),
  );
  const out = new Map<string, bigint>();
  for (const asset of datum.vesting) {
    const unit = asset.policyId + asset.assetName;
    const held = locked.get(unit) ?? 0n;
    const keep = remainder.get(unit) ?? 0n;
    out.set(unit, held > keep ? held - keep : 0n);
  }
  return out;
}

type PlutusJson = {
  constructor: number;
  fields: PlutusJson[];
  bytes?: string;
  int?: string | number;
  list?: PlutusJson[];
};

function decodeCredential(json: PlutusJson): VestingDatum["beneficiary"] {
  return {
    // deserializeDatum yields BigInt constructors (0n), not numbers.
    kind: Number(json.constructor) === 0 ? "key" : "script",
    hash: json.fields[0]!.bytes!,
  };
}

/** Decode an inline VestingDatum from its CBOR hex. */
export function decodeVestingDatum(datumCbor: string): VestingDatum {
  const json = deserializeDatum<PlutusJson>(datumCbor);
  const [beneficiary, locker, vesting, start, end, recovery] = json.fields;
  return {
    beneficiary: decodeCredential(beneficiary!),
    locker: decodeCredential(locker!),
    vesting: (vesting!.list ?? []).map((a) => ({
      policyId: a.fields[0]!.bytes!,
      assetName: a.fields[1]!.bytes!,
      total: BigInt(a.fields[2]!.int!),
    })),
    startTime: Number(start!.int!),
    endTime: Number(end!.int!),
    recoveryTime: Number(recovery!.int!),
  };
}

/** Validate a schedule the way the lock builder must (reject malformed). */
export function assertValidSchedule(datum: VestingDatum): void {
  if (!(datum.startTime < datum.endTime)) {
    throw new Error("startTime must be before endTime");
  }
  if (!(datum.endTime < datum.recoveryTime)) {
    throw new Error("recoveryTime must be strictly after endTime");
  }
  assertValidBundle(datum.vesting);
}

/** Build a datum with the bundle sorted into validator order. */
export function makeDatum(datum: VestingDatum): VestingDatum {
  const sorted = { ...datum, vesting: sortVestingBundle(datum.vesting) };
  assertValidSchedule(sorted);
  return sorted;
}

export type VestVaultInput = {
  provider: GiftCardProvider;
  network: NetworkInput;
  /** 0 = test networks (preprod/preview/devnet), 1 = mainnet. */
  networkId: 0 | 1;
  wallet: TxWallet;
};

export class VestVault {
  private readonly builder: TxBuilder;
  private readonly wallet: TxWallet;
  private readonly networkId: 0 | 1;

  constructor(input: VestVaultInput) {
    this.wallet = input.wallet;
    this.networkId = input.networkId;
    this.builder = new TxBuilder({
      network: input.network,
      provider: input.provider,
    });
  }

  /** The ContractsLibrary linear-vesting script address. */
  get address(): string {
    return vestingScriptAddress(this.networkId);
  }

  /** Lock a vesting bundle. Returns the built, unsigned transaction. */
  lock = async (datum: VestingDatum): Promise<BuiltTx> => {
    const sorted = makeDatum(datum);
    return this.builder.build(
      lockParts({ datum: sorted, networkId: this.networkId }),
      { payer: this.wallet },
    );
  };

  /**
   * Beneficiary partial/full claim valid from `now` (POSIX ms). Before
   * `endTime` the builder returns the required remainder to the script.
   */
  claim = async (vestingUtxo: UTxO, now: number): Promise<BuiltTx> => {
    const datum = decodeVestingDatum(vestingUtxo.output.plutusData!);
    return this.builder.build(
      claimParts({ vestingUtxo, datum, validFrom: now }),
      { payer: this.wallet },
    );
  };

  /** Locker recovery; valid from `now`, which must be >= recoveryTime. */
  cancel = async (vestingUtxo: UTxO, now: number): Promise<BuiltTx> => {
    const datum = decodeVestingDatum(vestingUtxo.output.plutusData!);
    return this.builder.build(
      cancelParts({ vestingUtxo, datum, validFrom: now }),
      { payer: this.wallet },
    );
  };
}
