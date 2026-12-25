import { Router } from "express";
import { z } from "zod";
import Restaurant from "../models/Restaurant.js";
import Dish from "../models/Dish.js";
import { requireAuth } from "../lib/auth.js";
import { HttpError } from "../lib/errors.js";
import { checkDish } from "../lib/safety.js";
import { isOpenNow } from "../lib/hours.js";

const router = Router();
const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const bool = z.enum(["true", "false"]).transform((v) => v === "true");

const menuQuery = z.object({
    q: z.string().trim().min(1).max(60).optional(),
    maxPrice: z.coerce.number().positive().optional(),
    minSpice: z.coerce.number().int().min(1).max(5).optional(),
    maxSpice: z.coerce.number().int().min(1).max(5).optional(),
    includeBlocked: bool.default(false),
});

router.get("/restaurants/:id/menu", requireAuth, async (req, res) => {
    const q = menuQuery.parse(req.query);
    const restaurant = await Restaurant.findById(req.params.id).lean();
    if (!restaurant) throw new HttpError(404, "Restaurant not found", "RESTAURANT_NOT_FOUND");

    const filter = { restaurantId: restaurant._id };
    if (q.q) filter.name = new RegExp(escapeRegex(q.q), "i");
    if (q.maxPrice) filter.price = { $lte: q.maxPrice };
    if (q.minSpice || q.maxSpice) {
        filter.spiceLevel = {};
        if (q.minSpice) filter.spiceLevel.$gte = q.minSpice;
        if (q.maxSpice) filter.spiceLevel.$lte = q.maxSpice;
    }
    const dishes = await Dish.find(filter).sort({ name: 1 }).lean();

    let blockedCount = 0;
    const out = [];
    for (const d of dishes) {
        const check = checkDish(req.user, d);
        if (!check.ok) {
            blockedCount += 1;
            if (!q.includeBlocked) continue;
        }
        out.push({
            id: d._id, name: d.name, vegType: d.vegType, jainFriendly: d.jainFriendly,
            spiceLevel: d.spiceLevel, allergens: d.allergens, price: d.price,
            prepMinutes: d.prepMinutes, rating: d.rating,
            allowed: check.ok, blockedReason: check.ok ? undefined : check.reason,
        });
    }

    res.json({
        restaurant: {
            id: restaurant._id, name: restaurant.name, city: restaurant.city,
            cuisine: restaurant.cuisine, rating: restaurant.rating,
            isOpenNow: isOpenNow(restaurant),
            // "description" is deliberately left out: it is untrusted text.
        },
        blockedCount,
        dishes: out,
    });
});

export default router;