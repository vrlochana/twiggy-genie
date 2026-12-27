import "dotenv/config";
import express from "express";
import helmet from "helmet";
import cors from "cors";
import mongoose from "mongoose";
import { ZodError } from "zod";
import restaurantRoutes from "./routes/restaurants.js";
import authRoutes from "./routes/auth.js";
import menuRoutes from "./routes/menu.js";
import cartRoutes from "./routes/cart.js";
import { HttpError } from "./lib/errors.js";
import orderRoutes from "./routes/orders.js";
import mcpRoutes from "./routes/mcp.js";
import chatRoutes from "./routes/chat.js";
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";

process.on("unhandledRejection", (err) => console.error("Unhandled rejection:", err));
process.on("uncaughtException", (err) => console.error("Uncaught exception:", err));

const app = express();
app.set("trust proxy", 1);
app.use(helmet({
    contentSecurityPolicy: {
        directives: {
            ...helmet.contentSecurityPolicy.getDefaultDirectives(),
            "upgrade-insecure-requests": null,
        },
    },
}));
app.use(cors());
app.use(express.json());

// Used by uptime checks. Does not touch the database.
app.get("/health", (req, res) => res.json({ status: "ok" }));

app.use("/api", authRoutes);

// // Temporary check that the database works. Replaced in the next step.
// app.get("/api/restaurants", async (req, res) => {
//     res.json(await Restaurant.find().limit(5));
// });
app.use("/api", restaurantRoutes);
app.use("/api", menuRoutes);
app.use("/api", cartRoutes);
app.use("/api", orderRoutes);
app.use(mcpRoutes);
// Serve the built web app (client is built into server/public).
// const publicDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "../public");
// if (fs.existsSync(publicDir)) {
//     app.use(express.static(publicDir));
//     app.use((req, res, next) => {
//         if (req.method !== "GET" || req.path.startsWith("/api") || req.path === "/mcp" || req.path === "/health") {
//             return next();
//         }
//         res.sendFile(path.join(publicDir, "index.html"));
//     });
// }
// Serve the built web app (client is built into server/public).
const publicDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "../public");
if (fs.existsSync(publicDir)) {
    app.use(express.static(publicDir));
    app.use((req, res, next) => {
        if (req.method !== "GET" || req.path.startsWith("/api") || req.path === "/mcp" || req.path === "/health") {
            return next();
        }
        res.sendFile(path.join(publicDir, "index.html"));
    });
}
app.use("/api", chatRoutes);

// Error handler. Must stay after all routes.
app.use((err, req, res, next) => {
    if (err instanceof HttpError) {
        return res.status(err.status).json({ error: err.message, code: err.code });
    }
    if (err instanceof ZodError) {
        return res.status(400).json({
            error: "Invalid input",
            details: err.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
        });
    }
    if (err?.code === 11000) return res.status(409).json({ error: "Already exists" });
    console.error(err);
    res.status(500).json({ error: "Server error" });
});

const port = process.env.PORT || 4000;
await mongoose.connect(process.env.MONGODB_URI);
app.listen(port, () => console.log(`Server running on ${port}`));