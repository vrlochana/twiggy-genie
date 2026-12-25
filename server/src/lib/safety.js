const ALIASES = {
    peanuts: ["peanut"], nuts: ["tree_nut", "peanut"], nut: ["tree_nut", "peanut"],
    treenut: ["tree_nut"], tree_nuts: ["tree_nut"], milk: ["dairy"], lactose: ["dairy"],
    wheat: ["gluten"], eggs: ["egg"], prawn: ["shellfish"], prawns: ["shellfish"],
    shrimp: ["shellfish"], soya: ["soy"],
};

export function normalizeAllergens(list = []) {
    const out = new Set();
    for (const raw of list) {
        const key = String(raw).trim().toLowerCase().replace(/[\s-]+/g, "_");
        (ALIASES[key] || [key]).forEach((a) => out.add(a));
    }
    return [...out];
}

// MongoDB filter for dishes this diet may eat. Unknown diets get the strictest rule.
export function dietFilter(diet, vegOnly = false) {
    const d = vegOnly && (diet === "nonveg" || diet === "eggetarian") ? "veg" : diet;
    if (d === "nonveg") return {};
    if (d === "eggetarian") return { vegType: { $in: ["veg", "egg"] } };
    if (d === "jain") return { vegType: "veg", jainFriendly: true };
    return { vegType: "veg" };
}

export function safeDishFilter(user, { vegOnly = false } = {}) {
    const filter = dietFilter(user.diet, vegOnly);
    const allergens = normalizeAllergens(user.allergens);
    if (allergens.length) filter.allergens = { $nin: allergens };
    return filter;
}

// The same rules for one dish already in memory (used in the cart and order steps).
export function checkDish(user, dish) {
    const blocked = normalizeAllergens(user.allergens).filter((a) => dish.allergens.includes(a));
    if (blocked.length) {
        return { ok: false, reason: `Contains ${blocked.join(", ")}, which you are allergic to` };
    }
    const d = user.diet;
    if (d === "nonveg") return { ok: true };
    if (d === "eggetarian") {
        return dish.vegType === "nonveg" ? { ok: false, reason: "Contains meat" } : { ok: true };
    }
    if (d === "jain") {
        return dish.vegType === "veg" && dish.jainFriendly
            ? { ok: true } : { ok: false, reason: "Not Jain-friendly" };
    }
    return dish.vegType === "veg" ? { ok: true } : { ok: false, reason: "Not vegetarian" };
}