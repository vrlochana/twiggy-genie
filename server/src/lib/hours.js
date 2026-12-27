const toMin = (hhmm) => {
    const [h, m] = hhmm.split(":").map(Number);
    return h * 60 + m;
};

function nowMinutesIST(date) {
    const parts = new Intl.DateTimeFormat("en-GB", {
        timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hour12: false,
    }).formatToParts(date);
    const h = Number(parts.find((p) => p.type === "hour").value) % 24;
    const m = Number(parts.find((p) => p.type === "minute").value);
    return h * 60 + m;
}

// Closed if the flag says so, or the time is outside opening hours.
// Handles hours that cross midnight, like 18:00-02:00.
export function isOpenNow(restaurant, date = new Date()) {
    if (!restaurant?.isOpen) return false;
    const [open, close] = String(restaurant.openHours || "").split("-");
    if (!open || !close) return false; // bad data counts as closed
    const now = nowMinutesIST(date);
    const o = toMin(open);
    const c = toMin(close);
    return o < c ? now >= o && now < c : now >= o || now < c;
}