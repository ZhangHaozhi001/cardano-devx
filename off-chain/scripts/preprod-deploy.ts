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

// NOTE: KoiosProvider(urlString) sends `Authorization: Bearer undefined`,
// which Koios rejects with 403 (and Mesh swallows it as empty UTxOs).
// The network-name constructor without a token sends no auth header.
const provider = process.env.KOIOS_URL
  ? new KoiosProvider(process.env.KOIOS_URL)
  : new KoiosProvider("preprod" as never, undefined as never);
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

// Behind a slow egress proxy, axios's default 5s proxy-tunnel timeout kills
// every Koios request (Mesh then reports empty UTxOs). If a proxy is set,
// give the tunnel a long timeout. No-op on a normal connection.
async function setupProxy() {
  const proxy = process.env.https_proxy ?? process.env.HTTPS_PROXY;
  if (!proxy) return;
  try {
    const { createRequire } = await import("node:module");
    const { HttpsProxyAgent } = createRequire(import.meta.url)(
      "https-proxy-agent",
    );
    const agent = new HttpsProxyAgent(proxy, { timeout: 180_000 });
    const instance = (provider as unknown as { _axiosInstance: { defaults: Record<string, unknown> } })
      ._axiosInstance;
    instance.defaults.httpsAgent = agent;
    instance.defaults.proxy = false;
    instance.defaults.timeout = 180_000;
  } catch {
    // https-proxy-agent unavailable: fall back to axios env-proxy handling.
  }
}

async function main() {
  await setupProxy();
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
    await built.sign();
    await built.submit();
    console.log("lock tx:", built.txHash);
    console.log("datum:", JSON.stringify(datum, (_, v) =>
      typeof v === "bigint" ? v.toString() : v));
  } else if (cmd === "claim") {
    const ref = process.argv[3]!;
    const [txHash, idx] = ref.split("#");
    const txUtxos = await provider.fetchUTxOs(txHash!);
    const vestingUtxo =
      txUtxos.find(
        (u) =>
          u.output.address === vault.address &&
          u.output.plutusData &&
          (idx === undefined || u.output.outputIndex === Number(idx)),
      ) ?? txUtxos.find((u) => u.output.address === vault.address && u.output.plutusData);
    if (!vestingUtxo) throw new Error("vesting UTxO not found");
    const built = await vault.claim(vestingUtxo, Date.now());
    await built.sign();
    await built.submit();
    console.log("claim tx:", built.txHash);
  }
}

main().catch((e) => {
  console.error(e?.stack ?? e);
  process.exit(1);
});
