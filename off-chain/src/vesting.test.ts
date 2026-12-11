import { describe, expect, it } from "vitest";

import {
  assertValidSchedule,
  claimableAt,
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
