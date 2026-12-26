// Deterministic checks on what the user typed. The model is never trusted to decide these.

const YES = /^(yes|yeah|yep|yup|y|ok|okay|sure|confirm|confirmed|go ahead|place it|place the order|do it|proceed|haan|ha|haa|theek hai|thik hai|sounds good|looks good|perfect|please do)\b/i;
const CHANGE = /\b(no|not|don'?t|dont|cancel|stop|wait|but|change|instead|remove|add|make it|swap|replace|less|more|nahi|nahin|mat|ruko)\b/i;

// A short, plain "yes" with no change request in it.
export function isApproval(text = "") {
    const t = String(text).trim();
    return t.length > 0 && t.length <= 60 && YES.test(t) && !CHANGE.test(t);
}

const LIMIT = /(?:under|below|within|less than|upto|up to|at most|max(?:imum)?|budget(?: of)?|not more than)\s*(?:rs\.?|rupees|inr|₹)?\s*(\d{2,6})/i;

// "under 300" -> 300. Returns null when the user gave no limit.
export function extractLimit(text = "") {
    const m = LIMIT.exec(String(text));
    return m ? Number(m[1]) : null;
}