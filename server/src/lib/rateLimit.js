import { HttpError } from "./errors.js";

// Small in-memory limiter. Enough for login and chat on one server.
export function rateLimit({ windowMs, max, keyFn }) {
    const hits = new Map();
    return (req, res, next) => {
        const key = keyFn(req);
        const now = Date.now();
        const recent = (hits.get(key) || []).filter((t) => now - t < windowMs);
        if (recent.length >= max) {
            return next(new HttpError(429, "Too many requests. Try again in a minute.", "RATE_LIMITED"));
        }
        recent.push(now);
        hits.set(key, recent);
        if (hits.size > 5000) {
            for (const [k, times] of hits) {
                if (times.every((t) => now - t >= windowMs)) hits.delete(k);
            }
        }
        next();
    };
}
