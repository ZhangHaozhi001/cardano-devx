import { serializeData } from "@meshsdk/core";
import { vestingDatumToData } from "@contracts-library/meshjs";
import { describe, expect, it } from "vitest";

import {
  assertValidSchedule,
  claimableAt,
  decodeVestingDatum,
  makeDatum,
  vestedQuantity,
  VestingDatum,
} from "./vesting.js";

const datum: VestingDatum = {
  beneficiary: { kind: "key", hash: "11".repeat(28) },
  locker: { kind: "key", hash: "44".repeat(28) },
  vesting: [{ policyId: "", assetName: "", total: 100n }],
  startTime: 1000,
  endTime: 2000,
  recoveryTime: 3000,
};

describe("vestedQuantity", () => {
  it("is zero at and before start", () => {
    expect(vestedQuantity(100n, 1000, 2000, 500)).toBe(0n);
    expect(vestedQuantity(100n, 1000, 2000, 1000)).toBe(0n);
  });
  it("releases linearly and floors", () => {
    expect(vestedQuantity(100n, 1000, 2000, 1500)).toBe(50n);
    expect(vestedQuantity(100n, 1000, 2000, 1333)).toBe(33n);
  });
  it("is total at and after end", () => {
    expect(vestedQuantity(100n, 1000, 2000, 2000)).toBe(100n);
    expect(vestedQuantity(100n, 1000, 2000, 9999)).toBe(100n);
  });
});

describe("claimableAt", () => {
  it("partial claim leaves the unvested remainder locked", () => {
    const locked = new Map([["", 100n]]);
    expect(claimableAt(datum, locked, 1500).get("")).toBe(50n);
  });
  it("after a partial claim only newly vested amounts unlock", () => {
    const locked = new Map([["", 50n]]);
    expect(claimableAt(datum, locked, 1750).get("")).toBe(25n);
  });
});

describe("assertValidSchedule / makeDatum", () => {
  it("accepts a well-formed schedule", () => {
    expect(() => assertValidSchedule(datum)).not.toThrow();
  });
  it("rejects recovery not strictly after end", () => {
    expect(() =>
      assertValidSchedule({ ...datum, recoveryTime: 2000 }),
    ).toThrow();
  });
  it("rejects duplicate assets", () => {
    expect(() =>
      assertValidSchedule({
        ...datum,
        vesting: [
          { policyId: "", assetName: "", total: 1n },
          { policyId: "", assetName: "", total: 2n },
        ],
      }),
    ).toThrow();
  });
  it("makeDatum sorts the bundle (ada first)", () => {
    const sorted = makeDatum({
      ...datum,
      vesting: [
        { policyId: "aa".repeat(28), assetName: "00", total: 5n },
        { policyId: "", assetName: "", total: 100n },
      ],
    });
    expect(sorted.vesting[0]!.policyId).toBe("");
  });
});

describe("claimableAt boundaries (polish round)", () => {
  it("is zero before start and everything after end", () => {
    const locked = new Map([["", 100n]]);
    expect(claimableAt(datum, locked, 500).get("")).toBe(0n);
    expect(claimableAt(datum, locked, 1000).get("")).toBe(0n);
    expect(claimableAt(datum, locked, 2000).get("")).toBe(100n);
    expect(claimableAt(datum, locked, 9999).get("")).toBe(100n);
  });
  it("handles multi-asset bundles per asset", () => {
    const multi: VestingDatum = {
      ...datum,
      vesting: [
        { policyId: "", assetName: "", total: 100n },
        { policyId: "aa".repeat(28), assetName: "5656", total: 40n },
      ],
    };
    const locked = new Map([
      ["", 100n],
      ["aa".repeat(28) + "5656", 40n],
    ]);
    const out = claimableAt(multi, locked, 1500);
    expect(out.get("")).toBe(50n);
    expect(out.get("aa".repeat(28) + "5656")).toBe(20n);
  });
  it("never goes negative when locked is below the remainder", () => {
    const locked = new Map([["", 10n]]);
    expect(claimableAt(datum, locked, 1500).get("")).toBe(0n);
  });
});

describe("assertValidSchedule rejects malformed schedules", () => {
  it("start not before end", () => {
    expect(() => assertValidSchedule({ ...datum, startTime: 2000 })).toThrow();
    expect(() =>
      assertValidSchedule({ ...datum, startTime: 3000, endTime: 2000 }),
    ).toThrow();
  });
  it("unsorted bundle is rejected until makeDatum sorts it", () => {
    const unsorted: VestingDatum = {
      ...datum,
      vesting: [
        { policyId: "aa".repeat(28), assetName: "00", total: 5n },
        { policyId: "", assetName: "", total: 100n },
      ],
    };
    expect(() => assertValidSchedule(unsorted)).toThrow();
    expect(() => makeDatum(unsorted)).not.toThrow();
  });
});

describe("decodeVestingDatum round-trip", () => {
  it("decodes key credentials as key (BigInt constructor regression)", () => {
    const cbor = serializeData(vestingDatumToData(datum));
    const decoded = decodeVestingDatum(cbor);
    expect(decoded.beneficiary).toEqual(datum.beneficiary);
    expect(decoded.locker).toEqual(datum.locker);
    expect(decoded.vesting).toEqual(datum.vesting);
    expect(decoded.startTime).toBe(datum.startTime);
    expect(decoded.endTime).toBe(datum.endTime);
    expect(decoded.recoveryTime).toBe(datum.recoveryTime);
  });
});
