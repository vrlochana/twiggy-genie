import { Router } from "express";
import { z } from "zod";
import { requireAuth } from "../lib/auth.js";
import {
    cancelOrder, getOrder, listOrders, placeOrder, previewOrder,
} from "../services/orders.js";

const router = Router();

const previewBody = z.object({
    maxTotal: z.number().positive().optional(),
    confirmHighValue: z.boolean().default(false),
    confirmOverBudget: z.boolean().default(false),
});
const placeBody = z.object({ confirmationId: z.string().trim().min(1) });

router.post("/orders/preview", requireAuth, async (req, res) => {
    res.json(await previewOrder(req.user, previewBody.parse(req.body ?? {})));
});

router.post("/orders", requireAuth, async (req, res) => {
    const { confirmationId } = placeBody.parse(req.body ?? {});
    res.status(201).json(await placeOrder(req.user, confirmationId));
});

router.get("/orders", requireAuth, async (req, res) => {
    res.json({ orders: await listOrders(req.user) });
});

// Pushes status changes into the chat. The client keeps the connection open.
router.get("/orders/stream", requireAuth, async (req, res) => {
    res.writeHead(200, {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
        "X-Accel-Buffering": "no",
    });
    let prev = null;
    let closed = false;
    let timer;
    const stop = () => { closed = true; clearInterval(timer); };
    req.on("close", stop);

    const tick = async () => {
        if (closed) return;
        try {
            const orders = await listOrders(req.user);
            const snapshot = Object.fromEntries(orders.map((o) => [o.id, o.status]));
            if (prev) {
                for (const order of orders) {
                    if (prev[order.id] && prev[order.id] !== order.status) {
                        res.write(`event: status\ndata: ${JSON.stringify({
                            id: order.id, status: order.status, restaurant: order.restaurant, total: order.total,
                        })}\n\n`);
                    }
                }
            }
            prev = snapshot;
            res.write(`event: orders\ndata: ${JSON.stringify({ orders })}\n\n`);
        } catch (err) {
            console.error("Order stream error:", err);
        }
    };

    await tick();
    if (!closed) timer = setInterval(tick, 4000);
});

router.get("/orders/:id", requireAuth, async (req, res) => {
    res.json(await getOrder(req.user, req.params.id));
});

router.post("/orders/:id/cancel", requireAuth, async (req, res) => {
    res.json(await cancelOrder(req.user, req.params.id));
});

export default router;