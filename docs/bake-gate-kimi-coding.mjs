#!/usr/bin/env node
/**
 * bake gate: kimi-coding provider must register K3 at full entitlement.
 *
 * Catches the silent-degradation failure mode where K3 "works" but is capped:
 *   - catalog discovery never lands (credential-read break on pi ≥0.80.9,
 *     network, or auth) → K3 falls back to the 262144 config default instead
 *     of the server-catalog context window
 *   - missing thinkingLevelMap: pi's selector gate hides xhigh/max → "max"
 *     clamps to "high" even though the catalog advertises effort "max"
 *
 * Both were observed live (2026-07-17): k3 registered at 262144 ctx and
 * thinking capped at high while model calls still succeeded — nothing else in
 * the bake pipeline noticed.
 *
 * Entitlement is CATALOG-DRIVEN as of extension 0.6.8 (upstream removed the
 * membership-tier system): K3's context window and efforts come from the live
 * /v1/models catalog for the logged-in account, not from a membership rank.
 * (Pre-0.6.8 a Moderato membership clamped K3 to 262144 by design; that clamp
 * is gone — the tripwire now is purely whether the catalog round-trip landed
 * and the account's catalog advertises K3 at full context.)
 *
 * Mechanism: spawn `ronin --mode rpc` against the LIVE agent dir (real kimi
 * OAuth creds), then assert via JSONL RPC:
 *   1. set_model kimi-coding/k3 succeeds            (model registered)
 *   2. get_state: model.contextWindow === EXPECT_CTX (catalog round-trip landed)
 *   3. get_state: model.thinkingLevelMap.max === "max" (selector gate satisfied)
 *   4. set_thinking_level max → get_state.thinkingLevel === "max" (not clamped)
 *
 * Env:
 *   RONIN_BIN            path to ronin launcher (default: bin/ronin.mjs, cwd-relative)
 *   PI_CODING_AGENT_DIR  agent dir with kimi-coding OAuth (default: ~/.pi/agent)
 *   KIMI_EXPECT_K3_CTX   expected k3 contextWindow (default: 1048576)
 *   KIMI_GATE_TIMEOUT_MS overall timeout (default: 90000)
 *
 * Exit 0 = PASS, 1 = FAIL. Prints one line per assertion plus PASS/FAIL.
 *
 * NOTE: requires network + a valid kimi-coding OAuth login whose server catalog
 * advertises K3 at full context (EXPECT_CTX). If the catalog reports a smaller
 * window for the account, set KIMI_EXPECT_K3_CTX to match or the gate FAILs
 * (the intended entitlement tripwire).
 */
import { spawn } from "node:child_process";
import { homedir } from "node:os";
import { join } from "node:path";

const RONIN_BIN = process.env.RONIN_BIN ?? join(process.cwd(), "bin", "ronin.mjs");
const AGENT_DIR = process.env.PI_CODING_AGENT_DIR ?? join(homedir(), ".pi", "agent");
const EXPECT_CTX = Number(process.env.KIMI_EXPECT_K3_CTX ?? 1048576);
const TIMEOUT_MS = Number(process.env.KIMI_GATE_TIMEOUT_MS ?? 90_000);

const failures = [];
function assert(name, ok, detail) {
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail ? ` — ${detail}` : ""}`);
  if (!ok) failures.push(name);
}

async function main() {
  const child = spawn(process.execPath, [RONIN_BIN, "--mode", "rpc"], {
    env: { ...process.env, PI_CODING_AGENT_DIR: AGENT_DIR },
    stdio: ["pipe", "pipe", "pipe"],
  });
  const stderr = [];
  child.stderr.on("data", (d) => stderr.push(d.toString()));

  let buffer = "";
  const pending = new Map();
  child.stdout.on("data", (d) => {
    buffer += d.toString();
    let idx;
    while ((idx = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, idx).trim();
      buffer = buffer.slice(idx + 1);
      if (!line) continue;
      let msg;
      try {
        msg = JSON.parse(line);
      } catch {
        continue;
      }
      if (msg.type === "response" && pending.has(msg.id)) {
        pending.get(msg.id)(msg);
        pending.delete(msg.id);
      }
    }
  });

  let seq = 0;
  const command = (type, fields = {}) =>
    new Promise((resolve, reject) => {
      const id = `gate-${++seq}`;
      pending.set(id, resolve);
      child.stdin.write(JSON.stringify({ id, type, ...fields }) + "\n");
      setTimeout(() => {
        if (pending.delete(id)) reject(new Error(`timeout waiting for ${type}`));
      }, TIMEOUT_MS).unref();
    });

  const kill = () => {
    try {
      child.kill("SIGTERM");
    } catch {}
    setTimeout(() => {
      try {
        child.kill("SIGKILL");
      } catch {}
    }, 5_000).unref();
  };
  const timeout = setTimeout(() => {
    console.error(`  ✗ gate timeout after ${TIMEOUT_MS}ms`);
    kill();
    process.exit(1);
  }, TIMEOUT_MS + 10_000);

  try {
    // 1. K3 registered and selectable
    const setModel = await command("set_model", { provider: "kimi-coding", modelId: "k3" });
    assert("kimi-coding/k3 registered", setModel.success === true, setModel.error);

    // 2.+3. Discovery landed: full context window + selector gate satisfied
    const state1 = await command("get_state");
    const model = state1.data?.model;
    assert(
      "k3 contextWindow is full entitlement",
      model?.contextWindow === EXPECT_CTX,
      `got ${model?.contextWindow}, expected ${EXPECT_CTX}`,
    );
    assert(
      "k3 thinkingLevelMap advertises max",
      model?.thinkingLevelMap?.max === "max",
      `got ${JSON.stringify(model?.thinkingLevelMap ?? null)}`,
    );

    // 4. max actually selectable (not clamped by pi's selector gate)
    await command("set_thinking_level", { level: "max" });
    const state2 = await command("get_state");
    assert(
      "thinking level max accepted (not clamped)",
      state2.data?.thinkingLevel === "max",
      `got ${state2.data?.thinkingLevel}`,
    );
  } catch (err) {
    assert("rpc round-trip", false, err.message);
  } finally {
    clearTimeout(timeout);
    kill();
  }

  if (failures.length > 0) {
    console.log(`FAIL kimi-coding gate (${failures.length} assertion(s))`);
    if (stderr.length > 0) console.log(`stderr tail: ${stderr.join("").slice(-500)}`);
    process.exit(1);
  }
  console.log("PASS kimi-coding gate");
  process.exit(0);
}

main();
