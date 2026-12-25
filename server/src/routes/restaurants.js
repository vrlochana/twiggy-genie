import { Router } from "express";
import { z } from "zod";
import Restaurant from "../models/Restaurant.js";
import Dish from "../models/Dish.js";
import { requireAuth } from "../lib/auth.js";
import { distanceKm, travelMinutes, userLocation } from "../lib/geo.js";
import { isOpenNow } from "../lib/hours.js";
import { safeDishFilter } from "../lib/safety.js";

const router = Router();
const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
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
    const q = searchQuery.parse(req.query);
    const user = req.user;

    const city = q.city || user.city;
    if (!city) {
        return res.status(400).json({ error: "Set a city in your profile or pass ?city=" });
    }
    const origin = q.city ? userLocation({ city: q.city }) : userLocation(user);
    if (!origin) return res.status(400).json({ error: "Unknown city" });

    const rFilter = { city: new RegExp(`^${escapeRegex(city)}$`, "i") };
    if (q.cuisine) rFilter.cuisine = new RegExp(`^${escapeRegex(q.cuisine)}$`, "i");
    if (q.minRating != null) rFilter.rating = { $gte: q.minRating };
    const restaurants = await Restaurant.find(rFilter).lean();

    // Only dishes this user may safely eat count towards a restaurant match.
    const dishFilter = {
        restaurantId: { $in: restaurants.map((r) => r._id) },
        ...safeDishFilter(user, { vegOnly: q.veg }),
    };
    if (q.maxPrice) dishFilter.price = { $lte: q.maxPrice };
    const dishes = await Dish.find(dishFilter).select("restaurantId price prepMinutes").lean();

    const stats = new Map();
    for (const d of dishes) {
        const s = stats.get(d.restaurantId) || { count: 0, minPrice: Infinity, minPrep: Infinity };
        s.count += 1;
        s.minPrice = Math.min(s.minPrice, d.price);
        s.minPrep = Math.min(s.minPrep, d.prepMinutes);
        stats.set(d.restaurantId, s);
    }

    const now = new Date();
    const results = [];
    for (const r of restaurants) {
        const s = stats.get(r._id);
        if (!s) continue;
        const open = isOpenNow(r, now);
        if (q.openNow && !open) continue;
        const km = distanceKm(origin, { lat: r.lat, lng: r.lng });
        const eta = s.minPrep + travelMinutes(km);
        if (q.maxEta && eta > q.maxEta) continue;
        results.push({
            id: r._id, name: r.name, city: r.city, cuisine: r.cuisine,
            rating: r.rating, priceBand: r.priceBand, isOpenNow: open,
            distanceKm: Math.round(km * 10) / 10, etaMinutes: eta,
            matchingDishes: s.count, startingPrice: s.minPrice,
            // "description" is deliberately left out: it is untrusted text.
        });
    }

    results.sort((a, b) => a.etaMinutes - b.etaMinutes || b.rating - a.rating);
    res.json({ count: results.length, restaurants: results.slice(0, q.limit) });
});

export default router;