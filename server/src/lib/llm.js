import { HttpError } from "./errors.js";

export function llmConfigured() {
    return Boolean(process.env.LLM_BASE_URL && process.env.LLM_API_KEY && process.env.LLM_MODEL);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Providers tell us how long to wait after a rate limit (in seconds).
function retryDelayMs(res, attempt) {
    const seconds = Number(res.headers.get("retry-after"));
    if (Number.isFinite(seconds) && seconds > 0) return Math.min(seconds * 1000, 15_000) + 250;
    return 1500 * attempt;
}

function isDailyLimit(status, text) {
    return status === 429 && /per day|\bRPD\b|\bTPD\b|daily/i.test(text);
}

function buildPayload(model, messages, tools) {
    const payload = {
        model,
        messages,
        tools,
        tool_choice: "auto",
        temperature: 0.2,
    };
    // "low", "medium", "high" work on gpt-oss-20b, gpt-oss-120b, and qwen3.8-27b.
    // "none" and "default" are only supported by qwen3.8-27b.
    const effort = process.env.LLM_REASONING_EFFORT?.trim();
    if (effort && !(model.includes("gpt-oss") && ["none", "default"].includes(effort))) {
        payload.reasoning_effort = effort;
    }
    return payload;
}

// Works with any provider that offers the OpenAI-style chat completions API
// (Groq, OpenRouter, Google's OpenAI-compatible endpoint, OpenAI itself).
export async function chatCompletion({ messages, tools }) {
    if (!llmConfigured()) {
        throw new HttpError(503, "The AI model is not configured on the server", "LLM_NOT_CONFIGURED");
    }
    const url = `${process.env.LLM_BASE_URL.replace(/\/+$/, "")}/chat/completions`;
    const models = [...new Set([
        process.env.LLM_MODEL,
        ...(process.env.LLM_FALLBACK_MODELS || "").split(","),
    ].map((m) => m?.trim()).filter(Boolean))];

    const MAX_ATTEMPTS = 3;
    let lastStatus = 0;
    let lastText = "";

    for (const model of models) {
        const body = JSON.stringify(buildPayload(model, messages, tools));

        for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
            let wait = 1500 * attempt;
            try {
                const res = await fetch(url, {
                    method: "POST",
                    headers: {
                        "Content-Type": "application/json",
                        Authorization: `Bearer ${process.env.LLM_API_KEY}`,
                    },
                    body,
                    signal: AbortSignal.timeout(45_000),
                });
                if (res.ok) return await res.json();
                lastStatus = res.status;
                lastText = (await res.text()).slice(0, 300);

                // Don't hang on daily caps or long retry-after waits; move straight to fallback.
                const retryAfter = Number(res.headers.get("retry-after"));
                if (isDailyLimit(res.status, lastText)) break;
                if (res.status === 429 && Number.isFinite(retryAfter) && retryAfter > 20) break;
                if (![429, 500, 502, 503, 504].includes(res.status)) break;
                wait = retryDelayMs(res, attempt);
            } catch (err) {
                lastStatus = 0;
                lastText = String(err?.message || err);
            }
            if (attempt < MAX_ATTEMPTS) await sleep(wait);
        }

        console.error("LLM error", model, lastStatus, lastText); // never log the key
        if (lastStatus === 401 || lastStatus === 403) break; // bad/blocked key won't pass on another model
    }

    if (lastStatus === 429) {
        throw new HttpError(
            429,
            "Genie is busy right now (the AI model's rate limit). Please try again in a minute.",
            "LLM_RATE_LIMITED",
        );
    }
    throw new HttpError(502, `The AI model returned an error (${lastStatus || "network"})`, "LLM_ERROR");
}