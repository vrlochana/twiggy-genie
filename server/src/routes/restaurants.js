import { Router } from "express";
import { z } from "zod";
import { requireAuth } from "../lib/auth.js";
import { searchRestaurants } from "../services/search.js";

const router = Router();
const bool = z.enum(["true", "false"]).transform((v) => v === "true");

const searchQuery = z.object({
    city: z.string().trim().min(1).optional(),
    cuisine: z.string().trim().min(1).optional(),
    veg: bool.optional(),
    maxPrice: z.coerce.number().positive().optional(),
    minRating: z.coerce.number().min(0).max(5).optional(),
    maxEta: z.coerce.number().positive().optional(),
    openNow: bool.default(true),
    limit: z.coerce.number().int().min(1).max(50).default(20),
});

router.get("/restaurants", requireAuth, async (req, res) => {
    res.json(await searchRestaurants(req.user, searchQuery.parse(req.query)));
});

export default router;