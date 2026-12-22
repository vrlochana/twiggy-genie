import "dotenv/config";
import express from "express";
import helmet from "helmet";
import cors from "cors";
import mongoose from "mongoose";
import Restaurant from "./models/Restaurant.js";

const app = express();
app.use(helmet());
app.use(cors());
app.use(express.json());

// Used by uptime checks. Does not touch the database.
app.get("/health", (req, res) => res.json({ status: "ok" }));

// Temporary check that the database works. Replaced tomorrow.
app.get("/api/restaurants", async (req, res) => {
    res.json(await Restaurant.find().limit(5));
});

const port = process.env.PORT || 4000;
await mongoose.connect(process.env.MONGODB_URI);
app.listen(port, () => console.log(`Server running on ${port}`));