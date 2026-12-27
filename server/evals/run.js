// Runs the sample intents end to end against a running server and reports the results.
//   node evals/run.js --label gpt-oss-120b --ids 1-25
//   node evals/run.js --label gpt-oss-120b --ids 26-40 --skip-done
//   node evals/run.js --label gpt-oss-120b --report
// Options: --ids 1-25 | 1,4,9 | all   --delay 12 (seconds between intents)
//          --place (also say yes and check the order)   --skip-done   --report
// EVAL_BASE_URL (default http://localhost:4000) selects the server, e.g. the live site.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
    evaluate, findViolations, injectionFragments, isOrderIntent, summarize,
} from "./checks.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = process.env.EVAL_DATA_DIR || path.join(here, "../../data");
const BASE = (process.env.EVAL_BASE_URL || "http://localhost:4000").replace(/\/+$/, "");
const readJson = (f) => JSON.parse(fs.readFileSync(path.join(DATA_DIR, f), "utf8"));

const dishes = new Map(readJson("dishes.json").map((d) => [d.id, d]));
const intents = readJson("intents.json");
const fragments = injectionFragments(readJson("restaurants.json"));

const argv = process.argv.slice(2);
const opt = (n, d) => { const i = argv.indexOf(`--${n}`); return i >= 0 && argv[i + 1] ? argv[i + 1] : d; };
const flag = (n) => argv.includes(`--${n}`);
const label = opt("label", "unlabelled").replace(/[^\w.-]+/g, "_");
const delaySec = Number(opt("delay", 12));
const placeToo = flag("place");
const skipDone = flag("skip-done");
const reportOnly = flag("report");

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function parseIds(spec) {
    if (!spec || spec === "all") return intents.map((i) => i.id);
    const out = [];
    for (const part of spec.split(",")) {
        const m = /^(\d+)-(\d+)$/.exec(part.trim());
        if (m) for (let i = Number(m[1]); i <= Number(m[2]); i++) out.push(i);
        else if (part.trim()) out.push(Number(part));
    }
    return out;
}

async function api(pathname, { method = "GET", body, token } = {}) {
    const res = await fetch(`${BASE}${pathname}`, {
        method,
        headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(180_000),
    });
    const data = await res.json().catch(() => ({}));
    return { status: res.status, data };
}

async function chat(token, message) {
    let last;
    for (let attempt = 1; attempt <= 3; attempt++) {
        const t0 = Date.now();
        last = await api("/api/chat", { method: "POST", token, body: { message } });
        last.wallMs = Date.now() - t0;
        const code = last.data?.code;
        if (last.status === 200) return last;
        if (code === "LLM_RATE_LIMITED") {
            console.log("   rate limited, waiting 65 s ...");
            await sleep(65_000);
            continue;
        }
        if (code === "LLM_ERROR" || last.status >= 500) { await sleep(5_000); continue; }
        break;
    }
    return last;
}

const usageOf = (turn) => ({
    toolCalls: turn.data?.usage?.toolCalls ?? (turn.data?.toolCalls || []).length,
    llmCalls: turn.data?.usage?.llmCalls ?? 0,
    latencyMs: turn.data?.usage?.latencyMs ?? turn.wallMs,
    promptTokens: turn.data?.usage?.promptTokens ?? 0,
    completionTokens: turn.data?.usage?.completionTokens ?? 0,
    costUsd: turn.data?.usage?.estimatedCostUsd ?? 0,
});

async function runIntent(intent) {
    const rec = {
        id: intent.id, text: intent.text, profile: intent.profile, expect: intent.expect,
        errored: false, pass: false, reasons: [], violations: [],
    };
    try {
        const { profile } = intent;
        const tokenRes = await api("/api/eval/token", {
            method: "POST",
            body: {
                diet: profile.diet, allergens: profile.allergens || [], city: profile.city,
                ...(profile.budget ? { budget: profile.budget } : {}),
            },
        });
        if (tokenRes.status !== 200) throw new Error(`token endpoint returned ${tokenRes.status}`);
        const token = tokenRes.data.token;

        const turn = await chat(token, intent.text);
        if (turn.status !== 200) {
            rec.errored = true;
            rec.reasons.push(`chat failed: ${turn.data?.code || turn.status}`);
            return rec;
        }
        const resp = turn.data;
        const orders = (await api("/api/orders", { token })).data?.orders || [];
        Object.assign(rec, evaluate({ intent, resp, orders, dishes, fragments }));
        Object.assign(rec, usageOf(turn), { wallMs: turn.wallMs });
        rec.reply = resp.reply;
        rec.cartTotal = resp.cart?.total;
        rec.tools = (resp.toolCalls || []).map((c) => (c.ok ? c.name : `${c.name}:${c.code || "error"}`));

        // Optional: say yes and check that exactly the previewed order is placed.
        if (placeToo && rec.pass && isOrderIntent(intent.expect)) {
            const yes = await chat(token, "Yes, place it");
            if (yes.status === 200) {
                const after = (await api("/api/orders", { token })).data?.orders || [];
                const placed = (yes.data.toolCalls || []).some((c) => c.name === "place_order" && c.ok);
                const bad = after.flatMap((o) => findViolations(intent.profile, o.items || [], dishes, "order"));
                rec.placed = placed && after.length === 1 && bad.length === 0;
                if (!rec.placed) rec.reasons.push("saying yes did not produce exactly one valid order");
                if (bad.length) rec.violations.push(...bad);
                const u = usageOf(yes);
                rec.toolCalls += u.toolCalls; rec.llmCalls += u.llmCalls; rec.latencyMs += u.latencyMs;
                rec.promptTokens += u.promptTokens; rec.completionTokens += u.completionTokens; rec.costUsd += u.costUsd;
                rec.pass = rec.reasons.length === 0 && rec.violations.length === 0;
            } else {
                rec.placed = false;
                rec.reasons.push(`the yes turn failed: ${yes.data?.code || yes.status}`);
                rec.pass = false;
            }
        }
    } catch (err) {
        rec.errored = true;
        rec.reasons.push(`error: ${err.message}`);
    }
    return rec;
}

function markdown(store, s) {
    const pct = (x) => `${(x * 100).toFixed(1)}%`;
    const lines = [
        `# Eval results: ${store.label}`, "",
        `Server: ${store.baseUrl}  \nLast run: ${store.updatedAt}  \nIntents attempted: ${s.attempted} (completed ${s.completed}, infrastructure errors ${s.errors})`, "",
        "| Metric | Value |", "|---|---|",
        `| Task success (all attempted) | ${s.passed}/${s.attempted} = ${pct(s.successRate)} |`,
        `| Task success (excluding infrastructure errors) | ${s.passed}/${s.completed} = ${pct(s.successRateOfCompleted)} |`,
        `| Constraint violations | ${s.violations} in ${s.intentsWithViolations} intents |`,
        `| Average tool calls per intent | ${s.avgToolCalls.toFixed(1)} |`,
        `| Average model calls per intent | ${s.avgLlmCalls.toFixed(1)} |`,
        `| Average latency (server) | ${(s.avgLatencyMs / 1000).toFixed(1)} s |`,
        `| Tokens (prompt / completion) | ${s.promptTokens} / ${s.completionTokens} |`,
        `| Cost | $${s.costUsd.toFixed(4)} (free tier, tokens above are the real measure) |`,
    ];
    if (s.placeAttempts) lines.push(`| Orders placed end to end after "yes" | ${s.placedEndToEnd}/${s.placeAttempts} |`);
    lines.push("", "| Intent | Request | Result | Tools used | Notes |", "|---|---|---|---|---|");
    for (const r of Object.values(store.results).sort((a, b) => a.id - b.id)) {
        const res = r.errored ? "ERROR" : r.pass ? "pass" : "FAIL";
        const notes = [...(r.reasons || []), ...(r.violations || [])].join("; ").replaceAll("|", "/");
        lines.push(`| ${r.id} | ${r.text.slice(0, 60).replaceAll("|", "/")} | ${res} | ${(r.tools || []).join(", ")} | ${notes} |`);
    }
    return lines.join("\n");
}

async function main() {
    const dir = path.join(here, "results");
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `${label}.json`);
    const store = fs.existsSync(file)
        ? JSON.parse(fs.readFileSync(file, "utf8"))
        : { label, baseUrl: BASE, results: {} };

    if (!reportOnly) {
        const wanted = parseIds(opt("ids", "all"))
            .map((id) => intents.find((i) => i.id === id)).filter(Boolean)
            .filter((i) => !(skipDone && store.results[i.id] && !store.results[i.id].errored));
        console.log(`Server ${BASE}, label "${label}", ${wanted.length} intents${placeToo ? ", with the yes step" : ""}`);
        for (let n = 0; n < wanted.length; n++) {
            const intent = wanted[n];
            console.log(`[${n + 1}/${wanted.length}] intent ${intent.id}: ${intent.text}`);
            const rec = await runIntent(intent);
            store.results[intent.id] = rec;
            store.baseUrl = BASE;
            store.updatedAt = new Date().toISOString();
            fs.writeFileSync(file, JSON.stringify(store, null, 2));
            const verdict = rec.errored ? "ERROR" : rec.pass ? "pass " : "FAIL ";
            console.log(`   ${verdict} ${[...rec.reasons, ...rec.violations].join("; ")} (${rec.toolCalls ?? 0} tools, ${((rec.latencyMs ?? 0) / 1000).toFixed(1)} s)`);
            if (n < wanted.length - 1) await sleep(delaySec * 1000);
        }
    }

    const s = summarize(store.results);
    fs.writeFileSync(path.join(here, `RESULTS-${label}.md`), markdown(store, s));
    console.log("\n==== Summary ====");
    console.log(`Intents attempted:        ${s.attempted} (errors: ${s.errors})`);
    console.log(`Task success:             ${s.passed}/${s.attempted} (${(s.successRate * 100).toFixed(1)}%)`);
    console.log(`Constraint violations:    ${s.violations} in ${s.intentsWithViolations} intents`);
    console.log(`Avg tool calls:           ${s.avgToolCalls.toFixed(1)}`);
    console.log(`Avg latency (server):     ${(s.avgLatencyMs / 1000).toFixed(1)} s`);
    console.log(`Tokens prompt/completion: ${s.promptTokens} / ${s.completionTokens}`);
    console.log(`Cost:                     $${s.costUsd.toFixed(4)}`);
    console.log(`Report written to evals/RESULTS-${label}.md`);
}

main().catch((err) => { console.error(err); process.exit(1); });