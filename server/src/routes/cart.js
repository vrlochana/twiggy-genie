import { Router } from "express";
import { z } from "zod";
import { requireAuth } from "../lib/auth.js";
import { addItem, clearCart, getCartView } from "../services/cart.js";

const router = Router();

const addBody = z.object({
    dishId: z.string().trim().regex(/^D\d{4}$/, "dishId looks like D0001"),
    qty: z.number().int().min(0).max(20).default(1),
    mode: z.enum(["add", "set"]).default("add"),
    replaceCart: z.boolean().default(false),
}).refine((b) => b.mode === "set" || b.qty >= 1, {
    message: "qty must be at least 1 when adding", path: ["qty"],
});

router.get("/cart", requireAuth, async (req, res) => {
    res.json(await getCartView(req.user));
});

router.post("/cart/items", requireAuth, async (req, res) => {
    res.json(await addItem(req.user, addBody.parse(req.body)));
});

router.delete("/cart", requireAuth, async (req, res) => {
    res.json(await clearCart(req.user));
});

export default router;