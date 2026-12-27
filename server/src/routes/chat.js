import { Router } from "express";
import { z } from "zod";
import { requireAuth } from "../lib/auth.js";
import { HttpError } from "../lib/errors.js";
import { resetConversation, runTurn } from "../services/agent.js";
import { rateLimit } from "../lib/rateLimit.js";

const router = Router();
const body = z.object({ message: z.string().trim().min(1).max(1000) });
const chatLimit = rateLimit({
    windowMs: 60_000,
    max: 20,
    keyFn: (req) => `chat:${req.user?._id || req.ip}`,
});

// JSON reply by default. With ?stream=1 (or Accept: text/event-stream) progress is streamed as events.
router.post("/chat", requireAuth, chatLimit, async (req, res) => {
    const { message } = body.parse(req.body ?? {});
    const wantsStream =
        req.query.stream === "1" || (req.headers.accept || "").includes("text/event-stream");

    if (!wantsStream) {
        return res.json(await runTurn(req.user, message));
    }

    res.writeHead(200, {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
        "X-Accel-Buffering": "no",
    });
    const send = (event, data) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    try {
        await runTurn(req.user, message, send);
    } catch (err) {
        if (!(err instanceof HttpError)) console.error(err);
        send("error", {
            error: err instanceof HttpError ? err.message : "Server error",
            code: err instanceof HttpError ? err.code : "SERVER_ERROR",
        });
    }
    res.end();
});

router.post("/chat/reset", requireAuth, async (req, res) => {
    await resetConversation(req.user);
    res.json({ ok: true });
});

export default router;