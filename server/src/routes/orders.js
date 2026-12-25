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

router.get("/orders/:id", requireAuth, async (req, res) => {
    res.json(await getOrder(req.user, req.params.id));
});

router.post("/orders/:id/cancel", requireAuth, async (req, res) => {
    res.json(await cancelOrder(req.user, req.params.id));
});

export default router;