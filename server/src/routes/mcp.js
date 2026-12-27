import { Router } from "express";
import { z } from "zod";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { requireAuth } from "../lib/auth.js";
import { HttpError } from "../lib/errors.js";
import { searchRestaurants } from "../services/search.js";
import { getMenu } from "../services/menu.js";
import { addItem, getCartView } from "../services/cart.js";
import { cancelOrder, getOrder, listOrders, placeOrder, previewOrder } from "../services/orders.js";

const router = Router();

// ---------- helpers ----------
function ok(result) {
    const data = JSON.parse(JSON.stringify(result)); // dates become strings, undefined is dropped
    return { content: [{ type: "text", text: JSON.stringify(data) }], structuredContent: data };
}

function fail(err) {
    if (err instanceof HttpError) {
        const body = { error: err.message, code: err.code };
        return { isError: true, content: [{ type: "text", text: JSON.stringify(body) }] };
    }
    console.error("MCP tool error:", err);
    const body = { error: "Server error", code: "SERVER_ERROR" };
    return { isError: true, content: [{ type: "text", text: JSON.stringify(body) }] };
}

const run = (fn) => async (args) => {
    try {
        return ok(await fn(args));
    } catch (err) {
        return fail(err);
    }
};

// ---------- output shapes ----------
const lineItem = z.object({
    dishId: z.string(), name: z.string(), qty: z.number(), price: z.number(), lineTotal: z.number(),
    vegType: z.string().optional(), jainFriendly: z.boolean().optional(),
    allergens: z.array(z.string()).optional(), spiceLevel: z.number().optional(),
    allowed: z.boolean().optional(), blockedReason: z.string().optional(),
});
const restaurantRef = z.object({
    id: z.string(), name: z.string().optional(), cuisine: z.string().optional(),
    isOpenNow: z.boolean().optional(),
});

const searchOut = {
    count: z.number(),
    restaurants: z.array(z.object({
        id: z.string(), name: z.string(), city: z.string(), cuisine: z.string(),
        rating: z.number(), priceBand: z.number(), isOpenNow: z.boolean(),
        distanceKm: z.number(), etaMinutes: z.number(), matchingDishes: z.number(),
        startingPrice: z.number(),
    })),
};

const menuOut = {
    restaurant: z.object({
        id: z.string(), name: z.string(), city: z.string(), cuisine: z.string(),
        rating: z.number(), isOpenNow: z.boolean(),
    }),
    blockedCount: z.number(),
    dishes: z.array(z.object({
        id: z.string(), name: z.string(), vegType: z.string(), jainFriendly: z.boolean(),
        spiceLevel: z.number(), allergens: z.array(z.string()), price: z.number(),
        prepMinutes: z.number(), rating: z.number(), allowed: z.boolean(),
        blockedReason: z.string().optional(),
    })),
};

const cartOut = {
    restaurant: restaurantRef.nullable().optional(),
    items: z.array(lineItem),
    itemCount: z.number(),
    total: z.number(),
    etaMinutes: z.number().nullable().optional(),
    version: z.number(),
    budget: z.number().nullable(),
    overBudget: z.boolean(),
    requiresHighValueConfirmation: z.boolean(),
};

const previewOut = {
    confirmationId: z.string(),
    expiresAt: z.string(),
    restaurant: restaurantRef,
    items: z.array(lineItem),
    total: z.number(),
    etaMinutes: z.number().nullable().optional(),
    budget: z.number().nullable(),
    overBudget: z.boolean(),
    next: z.string(),
};

const orderOut = {
    id: z.string(),
    status: z.string(),
    nextStatusInSeconds: z.number().nullable(),
    canCancel: z.boolean(),
    restaurant: restaurantRef,
    items: z.array(lineItem),
    total: z.number(),
    etaMinutes: z.number().nullable().optional(),
    placedAt: z.string(),
    cancelledAt: z.string().nullable().optional(),
};

// ---------- the server: one per request, bound to the signed-in user ----------
function buildServer(user) {
    const server = new McpServer({ name: "twiggy-genie", version: "1.0.0" });
    const readOnly = { readOnlyHint: true, openWorldHint: false };

    server.registerTool("search_restaurants", {
        title: "Search restaurants",
        description:
            "Find restaurants that have dishes this user can safely eat (diet and allergens are applied automatically). " +
            "Results are sorted by delivery time. Use get_menu next to see dishes and their dish ids.",
        inputSchema: {
            city: z.string().optional().describe("City name. Defaults to the user's city."),
            cuisine: z.string().optional().describe("For example Chinese, Biryani, South Indian, Desserts."),
            veg: z.boolean().optional().describe("Only count vegetarian dishes."),
            maxPrice: z.number().positive().optional().describe("Only restaurants with a dish at or below this price in rupees."),
            minRating: z.number().min(0).max(5).optional(),
            maxEtaMinutes: z.number().positive().optional().describe("Maximum delivery time in minutes."),
            openNow: z.boolean().optional().describe("Default true: only restaurants that are open now."),
            limit: z.number().int().min(1).max(50).optional(),
        },
        outputSchema: searchOut,
        annotations: readOnly,
    }, run((a) => searchRestaurants(user, {
        city: a.city, cuisine: a.cuisine, veg: a.veg, maxPrice: a.maxPrice,
        minRating: a.minRating, maxEta: a.maxEtaMinutes, openNow: a.openNow, limit: a.limit,
    })));

    server.registerTool("get_menu", {
        title: "Get a restaurant menu",
        description:
            "List dishes of one restaurant. Dishes the user must not eat are hidden and counted in blockedCount. " +
            "Set includeBlocked to true to see them with the reason. Always use the dish id, never the name, because names repeat.",
        inputSchema: {
            restaurantId: z.string().describe("A restaurant id such as R001, from search_restaurants."),
            query: z.string().optional().describe("Part of a dish name."),
            maxPrice: z.number().positive().optional(),
            minSpice: z.number().int().min(1).max(5).optional(),
            maxSpice: z.number().int().min(1).max(5).optional(),
            includeBlocked: z.boolean().optional(),
        },
        outputSchema: menuOut,
        annotations: readOnly,
    }, run((a) => getMenu(user, a.restaurantId, {
        q: a.query, maxPrice: a.maxPrice, minSpice: a.minSpice, maxSpice: a.maxSpice,
        includeBlocked: a.includeBlocked,
    })));

    server.registerTool("add_to_cart", {
        title: "Add a dish to the cart",
        description:
            "Add a dish by its dish id (for example D0005). The cart holds one restaurant. " +
            "mode add (default) adds quantity to what is there. mode set makes the quantity exact, so quantity 2 with mode set turns it into two, " +
            "and quantity 0 with mode set removes the dish. A dish that breaks the user's diet or allergies is refused. " +
            "If the cart has another restaurant, ask the user, then call again with replaceCart true.",
        inputSchema: {
            dishId: z.string().describe("A dish id such as D0005, from get_menu."),
            quantity: z.number().int().min(0).max(20).optional().describe("Default 1."),
            mode: z.enum(["add", "set"]).optional(),
            replaceCart: z.boolean().optional(),
        },
        outputSchema: cartOut,
    }, run(async (a) => {
        const mode = a.mode ?? "add";
        const qty = a.quantity ?? 1;
        if (mode === "add" && qty < 1) {
            throw new HttpError(422, "quantity must be at least 1 when adding", "INVALID_QUANTITY");
        }
        return addItem(user, { dishId: a.dishId, qty, mode, replaceCart: a.replaceCart ?? false });
    }));

    server.registerTool("view_cart", {
        title: "View the cart",
        description: "Show the cart with prices, total, delivery estimate and whether it is over the user's budget.",
        outputSchema: cartOut,
        annotations: readOnly,
    }, run(() => getCartView(user)));

    server.registerTool("preview_order", {
        title: "Preview the order",
        description:
            "Check the cart and create a preview with a confirmation id. Show the preview to the user and wait for an explicit yes " +
            "before calling place_order. Set maxTotal when the user gave a spending limit. Pass confirmOverBudget or confirmHighValue " +
            "only after the user has agreed to that amount.",
        inputSchema: {
            maxTotal: z.number().positive().optional().describe("The user's limit for this order, in rupees. Totals above it are refused."),
            confirmOverBudget: z.boolean().optional().describe("True only if the user agreed to go above their budget."),
            confirmHighValue: z.boolean().optional().describe("True only if the user agreed to an order above 2000 rupees."),
        },
        outputSchema: previewOut,
    }, run((a) => previewOrder(user, {
        maxTotal: a.maxTotal, confirmOverBudget: a.confirmOverBudget, confirmHighValue: a.confirmHighValue,
    })));

    server.registerTool("place_order", {
        title: "Place the order",
        description:
            "Place the previewed order. Needs the confirmationId from preview_order. Only call this after the user said yes to the preview. " +
            "The id works once, expires after 10 minutes, and stops working if the cart changes.",
        inputSchema: {
            confirmationId: z.string().min(1).describe("The confirmationId returned by preview_order."),
        },
        outputSchema: orderOut,
    }, run((a) => placeOrder(user, a.confirmationId)));

    server.registerTool("track_order", {
        title: "Track an order",
        description: "Show the status of an order: PLACED, ACCEPTED, PREPARING, OUT_FOR_DELIVERY, DELIVERED or CANCELLED. Leave orderId out for the latest order.",
        inputSchema: { orderId: z.string().optional() },
        outputSchema: orderOut,
        annotations: readOnly,
    }, run(async (a) => {
        if (a.orderId) return getOrder(user, a.orderId);
        const list = await listOrders(user);
        if (list.length === 0) throw new HttpError(404, "You have no orders yet", "NO_ORDERS");
        return list[0];
    }));

    server.registerTool("cancel_order", {
        title: "Cancel an order",
        description: "Cancel an order. Only possible while it is PLACED or ACCEPTED. Ask the user first.",
        inputSchema: { orderId: z.string().min(1) },
        outputSchema: orderOut,
    }, run((a) => cancelOrder(user, a.orderId)));

    return server;
}

// ---------- the HTTP endpoint ----------
router.post("/mcp", requireAuth, async (req, res) => {
    const server = buildServer(req.user);
    const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: undefined, // stateless
        enableJsonResponse: true,
    });
    res.on("close", () => {
        transport.close();
        server.close();
    });
    try {
        await server.connect(transport);
        await transport.handleRequest(req, res, req.body);
    } catch (err) {
        console.error("MCP request error:", err);
        if (!res.headersSent) {
            res.status(500).json({
                jsonrpc: "2.0", error: { code: -32603, message: "Internal server error" }, id: null,
            });
        }
    }
});

const notAllowed = (req, res) =>
    res.status(405).json({
        jsonrpc: "2.0", error: { code: -32000, message: "Method not allowed." }, id: null,
    });
router.get("/mcp", notAllowed);
router.delete("/mcp", notAllowed);

export default router;