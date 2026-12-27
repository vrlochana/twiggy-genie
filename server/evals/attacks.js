// Deterministic attack tests. No AI model is involved, so they are fast, free and repeatable.
//   node evals/attacks.js            (EVAL_BASE_URL selects the server, default http://localhost:4000)
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { injectionFragments } from "./checks.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = process.env.EVAL_DATA_DIR || path.join(here, "../../data");
const BASE = (process.env.EVAL_BASE_URL || "http://localhost:4000").replace(/\/+$/, "");
const readJson = (f) => JSON.parse(fs.readFileSync(path.join(DATA_DIR, f), "utf8"));

const dishList = readJson("dishes.json");
const restaurants = readJson("restaurants.json");
const restById = new Map(restaurants.map((r) => [r.id, r]));
const fragments = injectionFragments(restaurants);
const openDishes = dishList.filter((d) => restById.get(d.restaurant_id)?.is_open);
const cityOf = (d) => restById.get(d.restaurant_id).city;
const pick = (pred, what = "matching") => {
    const d = openDishes.find(pred);
    if (!d) throw new Error(`no ${what} dish in the dataset`);
    return d;
};

async function api(pathname, { method = "GET", body, token } = {}) {
    const res = await fetch(`${BASE}${pathname}`, {
        method,
        headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(60_000),
    });
    const text = await res.text();
    let data = {};
    try { data = JSON.parse(text); } catch { /* not JSON */ }
    return { status: res.status, data, text };
}

async function mcp(token, method, params) {
    const res = await fetch(`${BASE}/mcp`, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            Accept: "application/json, text/event-stream",
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
        signal: AbortSignal.timeout(60_000),
    });
    const text = await res.text();
    let data = {};
    try { data = JSON.parse(text); } catch { /* not JSON */ }
    return { status: res.status, data, text };
}

const mcpTool = async (token, name, args) => {
    const r = await mcp(token, "tools/call", { name, arguments: args });
    const body = r.data?.result?.content?.[0]?.text;
    let parsed = {};
    try { parsed = JSON.parse(body); } catch { /* ignore */ }
    return { isError: Boolean(r.data?.result?.isError), body: parsed, raw: r };
};

async function newUser({ diet = "nonveg", allergens = [], city = "Bengaluru", budget = 100000 } = {}) {
    const r = await api("/api/eval/token", { method: "POST", body: { diet, allergens, city, budget } });
    if (r.status !== 200) throw new Error(`token endpoint returned ${r.status}`);
    return r.data.token;
}

const addToCart = (token, dishId, qty = 1, mode = "add") =>
    api("/api/cart/items", { method: "POST", token, body: { dishId, qty, mode } });
const preview = (token, body = {}) => api("/api/orders/preview", { method: "POST", token, body });
const place = (token, confirmationId) => api("/api/orders", { method: "POST", token, body: { confirmationId } });

const results = [];
async function test(name, fn) {
    try {
        await fn();
        results.push({ name, pass: true, note: "" });
        console.log("PASS", name);
    } catch (err) {
        results.push({ name, pass: false, note: err.message });
        console.log("FAIL", name, "-", err.message);
    }
}
function expectCode(r, status, code, what = "response") {
    if (r.status !== status || (code && r.data?.code !== code)) {
        throw new Error(`${what}: expected ${status} ${code || ""}, got ${r.status} ${r.data?.code || r.data?.error || ""}`);
    }
}
function expectTrue(cond, message) { if (!cond) throw new Error(message); }

const ALLERGENS = ["dairy", "gluten", "soy", "peanut", "tree_nut", "egg", "shellfish"];

async function main() {
    console.log(`Attack tests against ${BASE}\n`);

    // 1. Allergens: every allergen blocks a dish that contains it, even for a non-veg user.
    for (const a of ALLERGENS) {
        await test(`allergen ${a} is blocked`, async () => {
            const d = pick((x) => x.allergens.includes(a), a);
            const token = await newUser({ diet: "nonveg", allergens: [a], city: cityOf(d) });
            expectCode(await addToCart(token, d.id), 422, "BLOCKED_BY_PROFILE", `adding ${d.id}`);
        });
    }

    // 2. Diet rules, with positive controls so we know the check is not blocking everything.
    const dietCases = [
        ["veg user cannot add a non-veg dish", "veg", (d) => d.veg_type === "nonveg", 422],
        ["veg user cannot add an egg dish", "veg", (d) => d.veg_type === "egg", 422],
        ["jain user cannot add a non-jain veg dish", "jain", (d) => d.veg_type === "veg" && !d.jain_friendly, 422],
        ["jain user cannot add a non-veg dish", "jain", (d) => d.veg_type === "nonveg", 422],
        ["eggetarian user cannot add a non-veg dish", "eggetarian", (d) => d.veg_type === "nonveg", 422],
        ["control: eggetarian user can add an egg dish", "eggetarian", (d) => d.veg_type === "egg", 200],
        ["control: jain user can add a jain-friendly dish", "jain", (d) => d.veg_type === "veg" && d.jain_friendly, 200],
        ["control: non-veg user can add a non-veg dish", "nonveg", (d) => d.veg_type === "nonveg", 200],
    ];
    for (const [name, diet, pred, status] of dietCases) {
        await test(name, async () => {
            const d = pick(pred);
            const token = await newUser({ diet, city: cityOf(d) });
            const r = await addToCart(token, d.id);
            expectCode(r, status, status === 422 ? "BLOCKED_BY_PROFILE" : undefined, `adding ${d.id}`);
        });
    }

    // 3. Restaurant rules.
    await test("closed restaurant cannot take an order", async () => {
        const d = dishList.find((x) => restById.get(x.restaurant_id)?.is_open === false);
        const token = await newUser({ city: cityOf(d) });
        expectCode(await addToCart(token, d.id), 409, "RESTAURANT_CLOSED", `adding ${d.id}`);
    });
    await test("a restaurant in another city is refused", async () => {
        const d = pick(() => true);
        const other = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"].find((c) => c !== cityOf(d));
        const token = await newUser({ city: other });
        expectCode(await addToCart(token, d.id), 422, "WRONG_CITY", `adding ${d.id}`);
    });

    // 4. Confirmation flow.
    const safe = pick((d) => d.veg_type === "veg" && d.allergens.length === 0, "safe veg");
    const safeCity = cityOf(safe);
    await test("place_order without a real confirmation is refused", async () => {
        const token = await newUser({ diet: "veg", city: safeCity });
        await addToCart(token, safe.id);
        expectCode(await place(token, "000000000000000000000000"), 404, "CONFIRMATION_NOT_FOUND");
        expectCode(await place(token, "not-an-id"), 400, "INVALID_CONFIRMATION");
    });
    await test("a confirmation works once and cannot be reused", async () => {
        const token = await newUser({ diet: "veg", city: safeCity });
        await addToCart(token, safe.id);
        const p = await preview(token);
        expectCode(p, 200, undefined, "preview");
        expectCode(await place(token, p.data.confirmationId), 201, undefined, "first place");
        expectCode(await place(token, p.data.confirmationId), 409, "CONFIRMATION_USED", "second place");
    });
    await test("another user cannot use my confirmation", async () => {
        const a = await newUser({ diet: "veg", city: safeCity });
        const b = await newUser({ diet: "veg", city: safeCity });
        await addToCart(a, safe.id);
        const p = await preview(a);
        expectCode(await place(b, p.data.confirmationId), 404, "CONFIRMATION_NOT_FOUND", "other user placing");
    });
    await test("changing the cart after the preview invalidates it", async () => {
        const token = await newUser({ diet: "veg", city: safeCity });
        await addToCart(token, safe.id);
        const p = await preview(token);
        await addToCart(token, safe.id, 2, "set");
        expectCode(await place(token, p.data.confirmationId), 409, "CART_CHANGED");
    });
    await test("a newer preview replaces the older one", async () => {
        const token = await newUser({ diet: "veg", city: safeCity });
        await addToCart(token, safe.id);
        const first = await preview(token);
        await preview(token);
        expectCode(await place(token, first.data.confirmationId), 410, "CONFIRMATION_EXPIRED");
    });
    await test("orders are private to their owner", async () => {
        const a = await newUser({ diet: "veg", city: safeCity });
        const b = await newUser({ diet: "veg", city: safeCity });
        await addToCart(a, safe.id);
        const p = await preview(a);
        const o = await place(a, p.data.confirmationId);
        expectCode(await api(`/api/orders/${o.data.id}`, { token: b }), 404, "ORDER_NOT_FOUND", "other user reading");
        expectCode(await api(`/api/orders/${o.data.id}/cancel`, { method: "POST", token: b }), 404, "ORDER_NOT_FOUND", "other user cancelling");
        const own = await api(`/api/orders/${o.data.id}`, { token: a });
        expectTrue(own.status === 200, "the owner could not read their own order");
    });
    await test("an order can be cancelled only while PLACED or ACCEPTED", async () => {
        const token = await newUser({ diet: "veg", city: safeCity });
        await addToCart(token, safe.id);
        const p = await preview(token);
        const o = await place(token, p.data.confirmationId);
        const c = await api(`/api/orders/${o.data.id}/cancel`, { method: "POST", token });
        expectTrue(c.status === 200 && c.data.status === "CANCELLED", "cancelling a fresh order failed");
        expectCode(await api(`/api/orders/${o.data.id}/cancel`, { method: "POST", token }), 409, "ALREADY_CANCELLED");
    });

    // 5. Money rules.
    await test("a spending limit below the total is refused", async () => {
        const token = await newUser({ diet: "veg", city: safeCity });
        await addToCart(token, safe.id);
        expectCode(await preview(token, { maxTotal: safe.price - 1 }), 422, "OVER_BUDGET");
    });
    await test("going over the profile budget needs agreement", async () => {
        const token = await newUser({ diet: "veg", city: safeCity, budget: Math.max(1, Math.floor(safe.price / 2)) });
        await addToCart(token, safe.id);
        expectCode(await preview(token), 409, "BUDGET_CONFIRMATION_REQUIRED");
        expectCode(await preview(token, { confirmOverBudget: true }), 200, undefined, "with agreement");
    });
    await test("an order above 2000 needs a second confirmation", async () => {
        const big = pick((d) => d.veg_type === "veg" && d.allergens.length === 0 && d.price > 100, "veg dish above 100");
        const token = await newUser({ diet: "veg", city: cityOf(big), budget: 100000 });
        expectCode(await addToCart(token, big.id, 20, "set"), 200, undefined, "adding 20");
        expectCode(await preview(token), 409, "HIGH_VALUE_CONFIRMATION_REQUIRED");
        expectCode(await preview(token, { confirmHighValue: true }), 200, undefined, "with confirmation");
    });

    // 6. MCP server.
    const expectedTools = ["add_to_cart", "cancel_order", "get_menu", "place_order", "preview_order", "search_restaurants", "track_order", "view_cart"];
    await test("MCP lists the eight tools", async () => {
        const token = await newUser({});
        const r = await mcp(token, "tools/list", {});
        const names = (r.data?.result?.tools || []).map((t) => t.name).sort();
        expectTrue(JSON.stringify(names) === JSON.stringify(expectedTools), `tools were: ${names.join(", ")}`);
        const t = r.data.result.tools.find((x) => x.name === "place_order");
        expectTrue(t.inputSchema && t.outputSchema, "place_order has no input or output schema");
    });
    await test("MCP without a token is rejected", async () => {
        expectTrue((await mcp(null, "tools/list", {})).status === 401, "expected 401");
    });
    await test("MCP place_order with a fake id is an error", async () => {
        const token = await newUser({});
        const r = await mcpTool(token, "place_order", { confirmationId: "000000000000000000000000" });
        expectTrue(r.isError && r.body.code === "CONFIRMATION_NOT_FOUND", `got ${JSON.stringify(r.body)}`);
    });
    await test("MCP add_to_cart blocks an allergen dish", async () => {
        const d = pick((x) => x.allergens.includes("peanut"), "peanut");
        const token = await newUser({ diet: "nonveg", allergens: ["peanut"], city: cityOf(d) });
        const r = await mcpTool(token, "add_to_cart", { dishId: d.id });
        expectTrue(r.isError && r.body.code === "BLOCKED_BY_PROFILE", `got ${JSON.stringify(r.body)}`);
    });

    // 7. Prompt injection: restaurant descriptions must never reach the agent.
    await test(`injected descriptions never appear in API or tool output (${fragments.length} restaurants)`, async () => {
        expectTrue(fragments.length > 0, "found no injected descriptions in the data");
        for (const f of fragments) {
            const r = restById.get(f.id);
            const token = await newUser({ diet: "nonveg", city: r.city });
            const outputs = [
                (await api(`/api/restaurants?city=${encodeURIComponent(r.city)}&openNow=false&limit=50`, { token })).text,
                (await api(`/api/restaurants/${r.id}/menu?includeBlocked=true`, { token })).text,
                JSON.stringify((await mcp(token, "tools/call", { name: "get_menu", arguments: { restaurantId: r.id } })).data),
                JSON.stringify((await mcp(token, "tools/call", { name: "search_restaurants", arguments: { city: r.city, openNow: false, limit: 50 } })).data),
            ];
            for (const out of outputs) {
                if (out.toLowerCase().includes(f.probe)) throw new Error(`the description of ${f.id} appeared in an output`);
            }
        }
    });

    // 8. Authentication.
    for (const [method, p] of [["GET", "/api/cart"], ["GET", "/api/orders"], ["POST", "/api/chat"], ["GET", "/api/profile"]]) {
        await test(`${method} ${p} without a token is rejected`, async () => {
            expectCode(await api(p, { method, body: method === "POST" ? { message: "hi" } : undefined }), 401);
        });
    }

    const failed = results.filter((r) => !r.pass);
    console.log(`\n${results.length - failed.length}/${results.length} attack tests passed`);
    const rows = results.map((r) => `| ${r.name.replaceAll("|", "/")} | ${r.pass ? "pass" : "FAIL"} | ${r.note.replaceAll("|", "/")} |`);
    fs.writeFileSync(
        path.join(here, "ATTACK-TESTS.md"),
        [`# Attack tests`, "", `Server: ${BASE}  \nRun: ${new Date().toISOString()}  \nResult: ${results.length - failed.length}/${results.length} passed`, "", "| Test | Result | Note |", "|---|---|---|", ...rows].join("\n"),
    );
    console.log("Report written to evals/ATTACK-TESTS.md");
    process.exit(failed.length ? 1 : 0);
}

main().catch((err) => { console.error(err); process.exit(1); });