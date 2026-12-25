import Restaurant from "../models/Restaurant.js";
import Dish from "../models/Dish.js";
import { HttpError } from "./../lib/errors.js";
import { distanceKm, travelMinutes, userLocation } from "../lib/geo.js";
import { isOpenNow } from "../lib/hours.js";
import { safeDishFilter } from "../lib/safety.js";

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// q: { city, cuisine, veg, maxPrice, minRating, maxEta, openNow, limit }
export async function searchRestaurants(user, q = {}) {
    const city = q.city || user.city;
    if (!city) {
        throw new HttpError(400, "Set a city in your profile or pass a city", "CITY_REQUIRED");
    }
    const origin = q.city ? userLocation({ city: q.city }) : userLocation(user);
    if (!origin) throw new HttpError(400, "Unknown city", "UNKNOWN_CITY");

    const openNow = q.openNow ?? true;
    const limit = q.limit ?? 20;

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
        if (openNow && !open) continue;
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
    return { count: results.length, restaurants: results.slice(0, limit) };
}