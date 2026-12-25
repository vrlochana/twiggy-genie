import mongoose from "mongoose";
import Cart from "../models/Cart.js";
import Confirmation from "../models/Confirmation.js";
import Dish from "../models/Dish.js";
import Order from "../models/Order.js";
import Restaurant from "../models/Restaurant.js";
import { HttpError } from "../lib/errors.js";
import { checkDish } from "../lib/safety.js";
import { HIGH_VALUE_LIMIT, assertCanOrderFrom, getCartView } from "./cart.js";

const CONFIRMATION_TTL_MS = 10 * 60 * 1000;
const SIM_SPEED = Number(process.env.ORDER_SIM_SPEED) || 1;

// Seconds after placing when each status begins (real time, times SIM_SPEED).
const STAGES = [
    ["PLACED", 0], ["ACCEPTED", 30], ["PREPARING", 90],
    ["OUT_FOR_DELIVERY", 210], ["DELIVERED", 330],
];
const CANCELLABLE = ["PLACED", "ACCEPTED"];

export function orderStatus(order, now = new Date()) {
    if (order.cancelledAt) return { status: "CANCELLED", nextInSeconds: null };
    const elapsed = ((now - order.placedAt) / 1000) * SIM_SPEED;
    let status = STAGES[0][0];
    let nextInSeconds = null;
    for (let i = 0; i < STAGES.length; i++) {
        if (elapsed >= STAGES[i][1]) {
            status = STAGES[i][0];
            nextInSeconds = STAGES[i + 1]
                ? Math.max(1, Math.ceil((STAGES[i + 1][1] - elapsed) / SIM_SPEED))
                : null;
        }
    }
    return { status, nextInSeconds };
}

async function orderView(order) {
    const restaurant = await Restaurant.findById(order.restaurantId).select("name").lean();
    const s = orderStatus(order);
    return {
        id: String(order._id),
        status: s.status,
        nextStatusInSeconds: s.nextInSeconds,
        canCancel: CANCELLABLE.includes(s.status),
        restaurant: { id: order.restaurantId, name: restaurant?.name },
        items: order.items.map((i) => ({
            dishId: i.dishId, name: i.name, qty: i.qty, price: i.price, lineTotal: i.price * i.qty,
        })),
        total: order.total,
        etaMinutes: order.etaMinutes,
        placedAt: order.placedAt,
        cancelledAt: order.cancelledAt,
    };
}

export async function previewOrder(user, opts = {}) {
    const { maxTotal, confirmHighValue = false, confirmOverBudget = false } = opts;

    const cart = await getCartView(user);
    if (cart.items.length === 0) throw new HttpError(422, "Your cart is empty", "CART_EMPTY");

    const restaurant = await Restaurant.findById(cart.restaurant.id).lean();
    assertCanOrderFrom(user, restaurant);

    const blocked = cart.items.find((i) => !i.allowed);
    if (blocked) {
        throw new HttpError(
            422, `"${blocked.name}" is not allowed for your profile: ${blocked.blockedReason}`,
            "BLOCKED_BY_PROFILE",
        );
    }

    if (maxTotal != null && cart.total > maxTotal) {
        throw new HttpError(
            422, `Total ₹${cart.total} is above the limit of ₹${maxTotal}. Remove items or ask the user.`,
            "OVER_BUDGET",
        );
    }
    if (cart.total > HIGH_VALUE_LIMIT && !confirmHighValue) {
        throw new HttpError(
            409,
            `This order is ₹${cart.total}, above ₹${HIGH_VALUE_LIMIT}. Ask the user to confirm this amount, then call again with confirmHighValue true.`,
            "HIGH_VALUE_CONFIRMATION_REQUIRED",
        );
    }
    if (maxTotal == null && user.budget != null && cart.total > user.budget && !confirmOverBudget) {
        throw new HttpError(
            409,
            `This order is ₹${cart.total}, above the user's budget of ₹${user.budget}. Ask the user, then call again with confirmOverBudget true.`,
            "BUDGET_CONFIRMATION_REQUIRED",
        );
    }

    const now = new Date();
    // Only the newest preview stays valid.
    await Confirmation.updateMany(
        { userId: user._id, usedAt: null, expiresAt: { $gt: now } },
        { $set: { expiresAt: now } },
    );
    const conf = await Confirmation.create({
        userId: user._id,
        cartVersion: cart.version,
        restaurantId: restaurant._id,
        items: cart.items.map((i) => ({ dishId: i.dishId, name: i.name, price: i.price, qty: i.qty })),
        total: cart.total,
        etaMinutes: cart.etaMinutes,
        highValueAcknowledged: cart.total > HIGH_VALUE_LIMIT,
        expiresAt: new Date(now.getTime() + CONFIRMATION_TTL_MS),
    });

    return {
        confirmationId: String(conf._id),
        expiresAt: conf.expiresAt,
        restaurant: { id: restaurant._id, name: restaurant.name },
        items: cart.items.map((i) => ({
            dishId: i.dishId, name: i.name, qty: i.qty, price: i.price, lineTotal: i.lineTotal,
        })),
        total: cart.total,
        etaMinutes: cart.etaMinutes,
        budget: cart.budget,
        overBudget: cart.overBudget,
        next: "Show this preview to the user and wait for an explicit yes before calling place_order.",
    };
}

export async function placeOrder(user, confirmationId) {
    if (!mongoose.isValidObjectId(confirmationId)) {
        throw new HttpError(400, "Invalid confirmation id", "INVALID_CONFIRMATION");
    }
    // Not found and "belongs to someone else" give the same answer, on purpose.
    const conf = await Confirmation.findOne({ _id: confirmationId, userId: user._id });
    if (!conf) {
        throw new HttpError(404, "Unknown confirmation id. Call preview_order first.", "CONFIRMATION_NOT_FOUND");
    }
    if (conf.usedAt) throw new HttpError(409, "This confirmation was already used", "CONFIRMATION_USED");
    if (conf.expiresAt <= new Date()) {
        throw new HttpError(410, "This confirmation expired. Call preview_order again.", "CONFIRMATION_EXPIRED");
    }
    if (conf.total > HIGH_VALUE_LIMIT && !conf.highValueAcknowledged) {
        throw new HttpError(409, "High value order was not confirmed", "HIGH_VALUE_CONFIRMATION_REQUIRED");
    }

    // Re-check everything, because the world may have changed since the preview.
    const cart = await Cart.findOne({ userId: user._id });
    if (!cart || cart.version !== conf.cartVersion) {
        throw new HttpError(409, "The cart changed after the preview. Preview again.", "CART_CHANGED");
    }
    const restaurant = await Restaurant.findById(conf.restaurantId).lean();
    assertCanOrderFrom(user, restaurant);
    const dishes = await Dish.find({ _id: { $in: conf.items.map((i) => i.dishId) } }).lean();
    const byId = new Map(dishes.map((d) => [d._id, d]));
    for (const item of conf.items) {
        const dish = byId.get(item.dishId);
        if (!dish) throw new HttpError(409, `"${item.name}" is no longer available`, "DISH_NOT_FOUND");
        const check = checkDish(user, dish);
        if (!check.ok) {
            throw new HttpError(422, `"${item.name}" is not allowed: ${check.reason}`, "BLOCKED_BY_PROFILE");
        }
        if (dish.price !== item.price) {
            throw new HttpError(409, `The price of "${item.name}" changed. Preview again.`, "PRICE_CHANGED");
        }
    }

    // One atomic step: only one request can ever claim this confirmation.
    const claimed = await Confirmation.findOneAndUpdate(
        { _id: conf._id, userId: user._id, usedAt: null, expiresAt: { $gt: new Date() } },
        { $set: { usedAt: new Date() } },
        { new: true },
    );
    if (!claimed) throw new HttpError(409, "This confirmation was already used", "CONFIRMATION_USED");

    let order;
    try {
        order = await Order.create({
            userId: user._id,
            restaurantId: conf.restaurantId,
            items: conf.items.map((i) => ({ dishId: i.dishId, name: i.name, price: i.price, qty: i.qty })),
            total: conf.total,
            confirmationId: conf._id,
            placedAt: new Date(),
            etaMinutes: conf.etaMinutes,
        });
    } catch (err) {
        await Confirmation.updateOne({ _id: conf._id }, { $unset: { usedAt: "" } }); // give it back
        throw err;
    }

    await Cart.updateOne(
        { userId: user._id },
        { $set: { items: [] }, $unset: { restaurantId: "" }, $inc: { version: 1 } },
    );
    return orderView(order);
}

async function findOwnOrder(user, orderId) {
    if (!mongoose.isValidObjectId(orderId)) throw new HttpError(404, "Order not found", "ORDER_NOT_FOUND");
    const order = await Order.findOne({ _id: orderId, userId: user._id });
    if (!order) throw new HttpError(404, "Order not found", "ORDER_NOT_FOUND");
    return order;
}

export async function getOrder(user, orderId) {
    return orderView(await findOwnOrder(user, orderId));
}

export async function listOrders(user) {
    const orders = await Order.find({ userId: user._id }).sort({ placedAt: -1 }).limit(20);
    return Promise.all(orders.map(orderView));
}

export async function cancelOrder(user, orderId) {
    const order = await findOwnOrder(user, orderId);
    const { status } = orderStatus(order);
    if (status === "CANCELLED") throw new HttpError(409, "Order is already cancelled", "ALREADY_CANCELLED");
    if (!CANCELLABLE.includes(status)) {
        throw new HttpError(
            409, `Order is already ${status.toLowerCase().replaceAll("_", " ")} and cannot be cancelled`,
            "CANNOT_CANCEL",
        );
    }
    const updated = await Order.findOneAndUpdate(
        { _id: order._id, userId: user._id, cancelledAt: null },
        { $set: { cancelledAt: new Date() } },
        { new: true },
    );
    if (!updated) throw new HttpError(409, "Order is already cancelled", "ALREADY_CANCELLED");
    return orderView(updated);
}