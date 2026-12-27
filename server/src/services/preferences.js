import Order from "../models/Order.js";
import Restaurant from "../models/Restaurant.js";

// A short note about past orders. Restaurant descriptions are never included.
export async function preferenceNote(user) {
    const orders = await Order.find({ userId: user._id, cancelledAt: null })
        .sort({ placedAt: -1 })
        .limit(15)
        .lean();
    if (orders.length === 0) return "Past orders: none yet.";

    const byRestaurant = new Map();
    const byDish = new Map();
    for (const order of orders) {
        byRestaurant.set(order.restaurantId, (byRestaurant.get(order.restaurantId) || 0) + 1);
        for (const item of order.items) {
            byDish.set(item.name, (byDish.get(item.name) || 0) + item.qty);
        }
    }

    const [restaurantId, times] = [...byRestaurant.entries()].sort((a, b) => b[1] - a[1])[0];
    const restaurant = await Restaurant.findById(restaurantId).select("name").lean();
    const dishes = [...byDish.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 3)
        .map(([name, qty]) => `${name} (${qty})`)
        .join(", ");
    const last = orders[0].items.map((i) => `${i.qty} x ${i.name}`).join(", ");

    return [
        `Past orders: ${orders.length}.`,
        `Usual restaurant: ${restaurant?.name || restaurantId} (${restaurantId}), ordered ${times} time(s).`,
        `Frequent dishes: ${dishes}.`,
        `Last order: ${last}.`,
    ].join(" ");
}
