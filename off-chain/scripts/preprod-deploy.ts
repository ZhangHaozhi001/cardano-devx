// Preprod deployment demo for VestVault.
//
// Generates (or reuses) a throwaway preprod wallet, locks a small linear
// vesting bundle at the ContractsLibrary vesting script address, then does a
// partial claim once part of the schedule has elapsed. Prints every tx hash
// so the README can list the deployed script address + evidence.
//
// Usage:  npx tsx scripts/preprod-deploy.ts [lock|claim <txHash#idx>|status]
// Env:    MNEMONIC (optional; generated and saved to ../../.env.local if absent)
//         KOIOS_URL (optional; default https://preprod.koios.rest/api/v1)
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  deserializeAddress,
  KoiosProvider,
  MeshWallet,
} from "@meshsdk/core";

import { VestVault } from "../src/vesting.js";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const envLocal = resolve(root, ".env.local");

function loadMnemonic(): string[] {
  if (process.env.MNEMONIC) return process.env.MNEMONIC.trim().split(/\s+/);
  if (existsSync(envLocal)) {
    const match = /^MNEMONIC=(.+)$/m.exec(readFileSync(envLocal, "utf-8"));
    if (match) return match[1]!.trim().split(/\s+/);
  }
  const mnemonic = MeshWallet.brew() as string[];
  writeFileSync(envLocal, `MNEMONIC=${mnemonic.join(" ")}\n`, { mode: 0o600 });
  console.log("Generated throwaway preprod wallet, saved to .env.local");
  return mnemonic;
}

const provider = new KoiosProvider(
  process.env.KOIOS_URL ?? "https://preprod.koios.rest/api/v1",
);
const wallet = new MeshWallet({
  networkId: 0,
  fetcher: provider,
  submitter: provider,
  key: { type: "mnemonic", words: loadMnemonic() },
});

const vault = new VestVault({
  provider,
  network: "preprod",
  networkId: 0,
  wallet,
});

async function main() {
  const address = await wallet.getChangeAddress();
  console.log("wallet:", address);
  console.log("vesting script address:", vault.address);
  const utxos = await provider.fetchAddressUTxOs(address);
  const lovelace = utxos.reduce(
    (sum, u) =>
      sum +
      BigInt(u.output.amount.find((a) => a.unit === "lovelace")?.quantity ?? "0"),
    0n,
  );
  console.log("balance lovelace:", lovelace.toString(), "utxos:", utxos.length);

  const cmd = process.argv[2] ?? "status";
  if (cmd === "status") return;
  if (lovelace === 0n) {
    console.log("Wallet unfunded — request test ADA from the preprod faucet:");
    console.log("https://docs.cardano.org/cardano-testnets/tools/faucet/");
    process.exit(2);
  }

  const { pubKeyHash } = deserializeAddress(address);
  if (cmd === "lock") {
    const now = Date.now();
    const datum = {
      beneficiary: { kind: "key" as const, hash: pubKeyHash },
      locker: { kind: "key" as const, hash: pubKeyHash },
      vesting: [{ policyId: "", assetName: "", total: 5_000_000n }],
      startTime: now - 60_000,
      endTime: now + 3_600_000,
      recoveryTime: now + 86_400_000,
    };
    const built = await vault.lock(datum);
    const signed = await built.sign();
    const txHash = await provider.submitTx(signed);
    console.log("lock tx:", txHash);
    console.log("datum:", JSON.stringify(datum, (_, v) =>
      typeof v === "bigint" ? v.toString() : v));
  } else if (cmd === "claim") {
    const ref = process.argv[3]!;
    const [txHash, idx] = ref.split("#");
    const txUtxos = await provider.fetchUTxOs(txHash!);
    const vestingUtxo = txUtxos.find(
      (u) => u.output.outputIndex === Number(idx ?? 0) && u.output.plutusData,
    ) ?? txUtxos.find((u) => u.output.plutusData);
    if (!vestingUtxo) throw new Error("vesting UTxO not found");
    const built = await vault.claim(vestingUtxo, Date.now());
    const signed = await built.sign();
    console.log("claim tx:", await provider.submitTx(signed));
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
