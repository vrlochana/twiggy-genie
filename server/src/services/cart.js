import Cart from "../models/Cart.js";
import Dish from "../models/Dish.js";
import Restaurant from "../models/Restaurant.js";
import { HttpError } from "../lib/errors.js";
import { checkDish } from "../lib/safety.js";
import { isOpenNow } from "../lib/hours.js";
import { distanceKm, travelMinutes, userLocation } from "../lib/geo.js";

export const MAX_QTY_PER_DISH = 20;
export const HIGH_VALUE_LIMIT = 2000;

// Closed restaurants and other-city restaurants cannot take this user's order.
export function assertCanOrderFrom(user, restaurant) {
    if (!isOpenNow(restaurant)) {
        throw new HttpError(409, `${restaurant.name} is closed right now`, "RESTAURANT_CLOSED");
    }
    if (user.city && restaurant.city.toLowerCase() !== user.city.trim().toLowerCase()) {
        throw new HttpError(422, `${restaurant.name} is not in ${user.city}`, "WRONG_CITY");
    }
}

export async function getCartView(user) {
    const cart = await Cart.findOne({ userId: user._id });
    const empty = {
        restaurant: null, items: [], itemCount: 0, total: 0,
        version: cart?.version ?? 0, budget: user.budget ?? null,
        overBudget: false, requiresHighValueConfirmation: false,
    };
    if (!cart || cart.items.length === 0) return empty;

    const restaurant = await Restaurant.findById(cart.restaurantId).lean();
    const dishes = await Dish.find({ _id: { $in: cart.items.map((i) => i.dishId) } }).lean();
    const byId = new Map(dishes.map((d) => [d._id, d]));

    const items = [];
    let total = 0;
    let maxPrep = 0;
    for (const line of cart.items) {
        const dish = byId.get(line.dishId);
        if (!dish) continue;
        const check = checkDish(user, dish); // re-checked, in case the profile changed
        const lineTotal = dish.price * line.qty;
        total += lineTotal;
        maxPrep = Math.max(maxPrep, dish.prepMinutes);
        items.push({
            dishId: dish._id, name: dish.name, qty: line.qty, price: dish.price, lineTotal,
            vegType: dish.vegType, jainFriendly: dish.jainFriendly, allergens: dish.allergens,
            spiceLevel: dish.spiceLevel,
            allowed: check.ok, blockedReason: check.ok ? undefined : check.reason,
        });
    }

    let etaMinutes = null;
    const origin = userLocation(user);
    if (origin && restaurant) {
        const km = distanceKm(origin, { lat: restaurant.lat, lng: restaurant.lng });
        etaMinutes = maxPrep + travelMinutes(km); // longest prep in the order + travel
    }

    return {
        restaurant: restaurant && {
            id: restaurant._id, name: restaurant.name, cuisine: restaurant.cuisine,
            isOpenNow: isOpenNow(restaurant),
        },
        items,
        itemCount: items.reduce((n, i) => n + i.qty, 0),
        total,
        etaMinutes,
        version: cart.version,
        budget: user.budget ?? null,
        overBudget: user.budget != null && total > user.budget,
        requiresHighValueConfirmation: total > HIGH_VALUE_LIMIT,
    };
}

// mode "add" adds qty to what is there. mode "set" sets the exact quantity (0 removes).
export async function addItem(user, { dishId, qty, mode, replaceCart = false }) {
    let cart = await Cart.findOne({ userId: user._id });
    if (!cart) cart = new Cart({ userId: user._id, items: [] });
    const existing = cart.items.find((i) => i.dishId === dishId);

    if (mode === "set" && qty === 0) {
        cart.items = cart.items.filter((i) => i.dishId !== dishId);
    } else {
        const dish = await Dish.findById(dishId).lean();
        if (!dish) throw new HttpError(404, "Dish not found", "DISH_NOT_FOUND");
        const restaurant = await Restaurant.findById(dish.restaurantId).lean();
        if (!restaurant) throw new HttpError(404, "Restaurant not found", "RESTAURANT_NOT_FOUND");

        assertCanOrderFrom(user, restaurant);

        const check = checkDish(user, dish);
        if (!check.ok) {
            throw new HttpError(422, `Cannot add "${dish.name}": ${check.reason}`, "BLOCKED_BY_PROFILE");
        }
        // if (cart.items.length > 0 && cart.restaurantId !== dish.restaurantId) {
        //     throw new HttpError(
        //         409, "Your cart has items from another restaurant. Clear it first.", "DIFFERENT_RESTAURANT",
        //     );
        // }
        if (cart.items.length > 0 && cart.restaurantId !== dish.restaurantId) {
            if (!replaceCart) {
                throw new HttpError(
                    409,
                    "Your cart has items from another restaurant. Ask the user whether to replace it, then call again with replaceCart true.",
                    "DIFFERENT_RESTAURANT",
                );
            }
            cart.items = []; // the user agreed to start a new cart
        }
        const newQty = mode === "set" ? qty : (existing?.qty ?? 0) + qty;
        if (newQty > MAX_QTY_PER_DISH) {
            throw new HttpError(422, `At most ${MAX_QTY_PER_DISH} of one dish`, "TOO_MANY");
        }
        if (existing) existing.qty = newQty;
        else cart.items.push({ dishId, qty: newQty });
        cart.restaurantId = dish.restaurantId;
    }

    if (cart.items.length === 0) cart.restaurantId = undefined;
    cart.version += 1; // any change invalidates earlier confirmations
    await cart.save();
    return getCartView(user);
}

export async function clearCart(user) {
    await Cart.findOneAndUpdate(
        { userId: user._id },
        { $set: { items: [] }, $unset: { restaurantId: "" }, $inc: { version: 1 } },
    );
    return getCartView(user);
}