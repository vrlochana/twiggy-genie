import Restaurant from "../models/Restaurant.js";
import Dish from "../models/Dish.js";
import { HttpError } from "../lib/errors.js";
import { checkDish } from "../lib/safety.js";
import { isOpenNow } from "../lib/hours.js";

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// q: { q, maxPrice, minSpice, maxSpice, includeBlocked }
export async function getMenu(user, restaurantId, q = {}) {
    const restaurant = await Restaurant.findById(restaurantId).lean();
    if (!restaurant) {
        throw new HttpError(
            404, "Restaurant not found. Use an id like R001 from search_restaurants.", "RESTAURANT_NOT_FOUND",
        );
    }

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
        const check = checkDish(user, d);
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

    return {
        restaurant: {
            id: restaurant._id, name: restaurant.name, city: restaurant.city,
            cuisine: restaurant.cuisine, rating: restaurant.rating,
            isOpenNow: isOpenNow(restaurant),
            // "description" is deliberately left out: it is untrusted text.
        },
        blockedCount,
        dishes: out,
    };
}