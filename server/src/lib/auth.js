import jwt from "jsonwebtoken";
import User from "../models/User.js";

export function signToken(userId, expiresIn = "7d") {
    return jwt.sign({ sub: String(userId) }, process.env.JWT_SECRET, { expiresIn });
}

// Middleware: finds the user from the Bearer token and puts it on req.user.
export async function requireAuth(req, res, next) {
    const [scheme, token] = (req.headers.authorization || "").split(" ");
    if (scheme !== "Bearer" || !token) {
        return res.status(401).json({ error: "Missing bearer token" });
    }
    try {
        const payload = jwt.verify(token, process.env.JWT_SECRET);
        const user = await User.findById(payload.sub);
        if (!user) return res.status(401).json({ error: "Unknown user" });
        req.user = user;
        next();
    } catch {
        res.status(401).json({ error: "Invalid or expired token" });
    }
}