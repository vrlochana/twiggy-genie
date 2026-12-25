import { Router } from "express";
import { z } from "zod";
import { requireAuth } from "../lib/auth.js";
import { getMenu } from "../services/menu.js";

const router = Router();
const bool = z.enum(["true", "false"]).transform((v) => v === "true");

const menuQuery = z.object({
    q: z.string().trim().min(1).max(60).optional(),
    maxPrice: z.coerce.number().positive().optional(),
    minSpice: z.coerce.number().int().min(1).max(5).optional(),
    maxSpice: z.coerce.number().int().min(1).max(5).optional(),
    includeBlocked: bool.default(false),
});

router.get("/restaurants/:id/menu", requireAuth, async (req, res) => {
    res.json(await getMenu(req.user, req.params.id, menuQuery.parse(req.query)));
});

export default router;