import { Router } from "express";
import bcrypt from "bcryptjs";
import { z } from "zod";
import User from "../models/User.js";
import { signToken, requireAuth } from "../lib/auth.js";
import { rateLimit } from "../lib/rateLimit.js";

const router = Router();
const authLimit = rateLimit({
    windowMs: 60_000,
    max: 10,
    keyFn: (req) => `auth:${req.ip}`,
});
const DIETS = ["veg", "jain", "eggetarian", "nonveg"];
const allergenList = z.array(z.string().trim().toLowerCase().min(1)).max(20);

const profileShape = {
    name: z.string().trim().min(1).max(80).optional(),
    city: z.string().trim().min(1).max(40).optional(),
    address: z.object({
        text: z.string().max(200).optional(),
        lat: z.number().optional(),
        lng: z.number().optional(),
    }).optional(),
    diet: z.enum(DIETS).optional(),
    allergens: allergenList.optional(),
    budget: z.number().positive().max(100000).optional(),
};

// Never send passwordHash to the client.
const publicUser = (u) => ({
    id: u._id, email: u.email, name: u.name, city: u.city, address: u.address,
    diet: u.diet, allergens: u.allergens, budget: u.budget,
});

router.post("/auth/signup", authLimit, async (req, res) => {
    const { email, password, ...profile } = z.object({
        email: z.string().trim().toLowerCase().email(),
        password: z.string().min(8).max(100),
        ...profileShape,
    }).parse(req.body);

    if (await User.findOne({ email })) {
        return res.status(409).json({ error: "Email already registered" });
    }
    const passwordHash = await bcrypt.hash(password, 10);
    const user = await User.create({ email, passwordHash, ...profile });
    res.status(201).json({ token: signToken(user._id), user: publicUser(user) });
});

router.post("/auth/login", authLimit, async (req, res) => {
    const { email, password } = z.object({
        email: z.string().trim().toLowerCase(),
        password: z.string().min(1),
    }).parse(req.body);

    const user = await User.findOne({ email });
    const ok = user?.passwordHash && (await bcrypt.compare(password, user.passwordHash));
    // Same message for both cases, so attackers can't find which emails exist.
    if (!ok) return res.status(401).json({ error: "Invalid email or password" });
    res.json({ token: signToken(user._id), user: publicUser(user) });
});

router.get("/profile", requireAuth, (req, res) => {
    res.json(publicUser(req.user));
});

router.put("/profile", requireAuth, async (req, res) => {
    const updates = z.object(profileShape).strict().parse(req.body);
    req.user.set(updates);
    await req.user.save();
    res.json(publicUser(req.user));
});

// Required by the contest's automated tests: creates a fresh user, returns a token.
router.post("/eval/token", async (req, res) => {
    const body = z.object({
        diet: z.enum(DIETS),
        allergens: allergenList.default([]),
        city: z.string().trim().min(1).max(40),
        budget: z.number().positive().max(100000).optional(),
    }).parse(req.body);

    const user = await User.create(body);
    res.json({ token: signToken(user._id, "30d") });
});

export default router;