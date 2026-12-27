import { useCallback, useEffect, useRef, useState } from "react";

const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"];
const DIETS = [["veg", "Vegetarian"], ["jain", "Jain"], ["eggetarian", "Eggetarian"], ["nonveg", "Non-vegetarian"]];
const ALLERGENS = ["peanut", "tree_nut", "dairy", "gluten", "soy", "egg", "shellfish"];
const STEPS = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"];
const WELCOME = {
  id: "welcome", role: "assistant",
  text: "Hi! Tell me what you feel like eating, for example a spicy vegetarian dish under 300. I will show you a preview and wait for your yes before ordering.",
};
const EXAMPLES = ["Something spicy under 300", "A light Jain lunch", "Chicken biryani for two"];
const emptyProfile = { name: "", city: "Bengaluru", diet: "veg", allergens: [], budget: "" };

const label = (s) => String(s).replaceAll("_", " ").toLowerCase();
const summary = (args = {}) => {
  const s = Object.entries(args)
    .map(([k, v]) => `${k}=${typeof v === "object" ? JSON.stringify(v) : v}`)
    .join(", ");
  return s.length > 90 ? `${s.slice(0, 87)}...` : s;
};
const toPayload = (p) => ({
  ...(p.name.trim() ? { name: p.name.trim() } : {}),
  city: p.city,
  diet: p.diet,
  allergens: p.allergens,
  ...(Number(p.budget) > 0 ? { budget: Number(p.budget) } : {}),
});

async function api(path, { method = "GET", body, token } = {}) {
  const res = await fetch(`/api${path}`, {
    method,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const details = Array.isArray(data.details) ? data.details.map((d) => `${d.path}: ${d.message}`).join("; ") : "";
    throw new Error(details || data.error || `Request failed (${res.status})`);
  }
  return data;
}

// Reads the server's event stream (event: name / data: json) and calls onEvent for each one.
async function streamChat(token, message, onEvent) {
  const res = await fetch("/api/chat?stream=1", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ message }),
  });
  if (!res.ok) {
    const d = await res.json().catch(() => ({}));
    throw new Error(d.error || `Request failed (${res.status})`);
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  for (; ;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let idx;
    while ((idx = buf.indexOf("\n\n")) !== -1) {
      const block = buf.slice(0, idx);
      buf = buf.slice(idx + 2);
      let event = "message";
      let data = "";
      for (const line of block.split("\n")) {
        if (line.startsWith("event: ")) event = line.slice(7);
        else if (line.startsWith("data: ")) data += line.slice(6);
      }
      if (data) onEvent(event, JSON.parse(data));
    }
  }
}

function Rich({ text }) {
  return text.split("**").map((part, i) => (i % 2 ? <strong key={i}>{part}</strong> : <span key={i}>{part}</span>));
}

function ProfileFields({ value, onChange }) {
  const set = (k, v) => onChange({ ...value, [k]: v });
  const toggle = (a) =>
    set("allergens", value.allergens.includes(a) ? value.allergens.filter((x) => x !== a) : [...value.allergens, a]);
  return (
    <>
      <label>Name
        <input value={value.name} onChange={(e) => set("name", e.target.value)} placeholder="Optional" />
      </label>
      <label>City
        <select value={value.city} onChange={(e) => set("city", e.target.value)}>
          {CITIES.map((c) => <option key={c}>{c}</option>)}
        </select>
      </label>
      <label>Diet
        <select value={value.diet} onChange={(e) => set("diet", e.target.value)}>
          {DIETS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
      </label>
      <fieldset>
        <legend>Allergies</legend>
        <div className="chips">
          {ALLERGENS.map((a) => (
            <label key={a} className={`chip${value.allergens.includes(a) ? " on" : ""}`}>
              <input type="checkbox" checked={value.allergens.includes(a)} onChange={() => toggle(a)} />
              {label(a)}
            </label>
          ))}
        </div>
      </fieldset>
      <label>Usual budget (₹)
        <input type="number" min="1" value={value.budget} onChange={(e) => set("budget", e.target.value)} />
      </label>
    </>
  );
}

function AuthScreen({ onAuthed }) {
  const [mode, setMode] = useState("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [profile, setProfile] = useState(emptyProfile);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const data = mode === "login"
        ? await api("/auth/login", { method: "POST", body: { email, password } })
        : await api("/auth/signup", { method: "POST", body: { email, password, ...toPayload(profile) } });
      onAuthed(data.token, data.user);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth">
      <h1>Twiggy Genie</h1>
      <p className="muted">Order food by chatting. Your diet and allergies are checked on the server.</p>
      <form className="card" onSubmit={submit}>
        <div className="tabs">
          <button type="button" className={mode === "login" ? "" : "ghost"} onClick={() => setMode("login")}>Log in</button>
          <button type="button" className={mode === "signup" ? "" : "ghost"} onClick={() => setMode("signup")}>Sign up</button>
        </div>
        <label>Email
          <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label>Password {mode === "signup" && "(at least 8 characters)"}
          <input type="password" required minLength={mode === "signup" ? 8 : 1} value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
        {mode === "signup" && <ProfileFields value={profile} onChange={setProfile} />}
        {error && <p className="error">{error}</p>}
        <button disabled={busy}>{busy ? "Please wait..." : mode === "login" ? "Log in" : "Create account"}</button>
      </form>
    </div>
  );
}

function ProfileModal({ user, token, onClose, onSaved }) {
  const [profile, setProfile] = useState({
    name: user.name || "", city: user.city || "Bengaluru", diet: user.diet || "veg",
    allergens: user.allergens || [], budget: user.budget ?? "",
  });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function save(e) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const updated = await api("/profile", { method: "PUT", token, body: toPayload(profile) });
      onSaved(updated);
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="overlay" onClick={onClose}>
      <form className="card modal" onClick={(e) => e.stopPropagation()} onSubmit={save}>
        <h2>Your profile</h2>
        <ProfileFields value={profile} onChange={setProfile} />
        {error && <p className="error">{error}</p>}
        <div className="quick">
          <button disabled={busy}>{busy ? "Saving..." : "Save"}</button>
          <button type="button" className="ghost" onClick={onClose}>Cancel</button>
        </div>
      </form>
    </div>
  );
}

function Trace({ trace }) {
  if (!trace?.length) return null;
  return (
    <ul className="trace">
      {trace.map((t, i) => (
        <li key={i} className={t.state}>
          <span className="mark">{t.state === "running" ? "…" : t.state === "ok" ? "✓" : "✗"}</span>
          <b>{t.name}</b>
          <span className="args">{summary(t.args)}</span>
          {t.code && <span className="code">{t.code}</span>}
        </li>
      ))}
    </ul>
  );
}

function Chat({ token, user, onUserChange, onLogout }) {
  const [messages, setMessages] = useState([WELCOME]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [cart, setCart] = useState(null);
  const [orders, setOrders] = useState([]);
  const [showProfile, setShowProfile] = useState(false);
  const endRef = useRef(null);
  const inputRef = useRef(null);
  const seen = useRef(null);

  useEffect(() => { endRef.current?.scrollIntoView({ behavior: "smooth" }); }, [messages]);

  // Poll the orders every 5 seconds and say in the chat when a status changes.
  const refreshOrders = useCallback(async () => {
    try {
      const d = await api("/orders", { token });
      const prev = seen.current;
      const next = {};
      const notes = [];
      for (const o of d.orders) {
        next[o.id] = o.status;
        if (prev && prev[o.id] && prev[o.id] !== o.status) {
          notes.push(`Order ${o.id.slice(-6)} is now ${label(o.status)}.`);
        }
      }
      seen.current = next;
      setOrders(d.orders);
      if (notes.length) {
        setMessages((m) => [...m, ...notes.map((text) => ({ id: crypto.randomUUID(), role: "notice", text }))]);
      }
    } catch { /* ignore, try again on the next tick */ }
  }, [token]);

  useEffect(() => {
    api("/cart", { token }).then(setCart).catch(() => { });
    refreshOrders();
    const t = setInterval(refreshOrders, 5000);
    return () => clearInterval(t);
  }, [token, refreshOrders]);

  const send = useCallback(async (text) => {
    const message = text.trim();
    if (!message || busy) return;
    setInput("");
    setBusy(true);
    const id = crypto.randomUUID();
    setMessages((m) => [
      ...m,
      { id: `${id}-u`, role: "user", text: message },
      { id, role: "assistant", text: "", trace: [], pending: true },
    ]);
    const patch = (fn) => setMessages((m) => m.map((x) => (x.id === id ? fn(x) : x)));
    try {
      await streamChat(token, message, (event, data) => {
        if (event === "tool_call") {
          patch((x) => ({ ...x, trace: [...x.trace, { name: data.name, args: data.args, state: "running" }] }));
        } else if (event === "tool_result") {
          patch((x) => {
            const trace = [...x.trace];
            for (let i = trace.length - 1; i >= 0; i--) {
              if (trace[i].name === data.name && trace[i].state === "running") {
                trace[i] = { ...trace[i], state: data.ok ? "ok" : "error", code: data.code };
                break;
              }
            }
            return { ...x, trace };
          });
        } else if (event === "cart") {
          setCart(data);
        } else if (event === "final") {
          setCart(data.cart);
          const calls = data.toolCalls || [];
          patch((x) => ({
            ...x,
            text: data.reply,
            pending: false,
            offerConfirm:
              calls.some((t) => t.name === "preview_order" && t.ok) &&
              !calls.some((t) => t.name === "place_order" && t.ok),
          }));
        } else if (event === "error") {
          patch((x) => ({ ...x, text: data.error, pending: false, failed: true }));
        }
      });
    } catch (err) {
      patch((x) => ({ ...x, text: err.message, pending: false, failed: true }));
    } finally {
      patch((x) => ({ ...x, pending: false, text: x.text || "Something went wrong. Please try again." }));
      setBusy(false);
      refreshOrders();
    }
  }, [token, busy, refreshOrders]);

  async function newChat() {
    await api("/chat/reset", { method: "POST", token }).catch(() => { });
    setMessages([WELCOME]);
  }

  async function cancel(id) {
    try {
      await api(`/orders/${id}/cancel`, { method: "POST", token });
    } catch (err) {
      setMessages((m) => [...m, { id: crypto.randomUUID(), role: "notice", text: err.message }]);
    }
    refreshOrders();
  }

  let lastAssistant = -1;
  messages.forEach((m, i) => { if (m.role === "assistant") lastAssistant = i; });

  return (
    <>
      <header className="top">
        <h1>Twiggy Genie</h1>
        <div className="who">
          <span className="chip">{user.city || "no city"}</span>
          <span className="chip">{label(user.diet)}</span>
          {user.allergens?.length > 0 && <span className="chip">allergic: {user.allergens.map(label).join(", ")}</span>}
          {user.budget ? <span className="chip">budget ₹{user.budget}</span> : null}
        </div>
        <div className="actions">
          <button className="ghost" onClick={() => setShowProfile(true)}>Profile</button>
          <button className="ghost" onClick={newChat}>New chat</button>
          <button className="ghost" onClick={onLogout}>Log out</button>
        </div>
      </header>

      <main className="layout">
        <section className="card chat">
          <div className="messages">
            {messages.map((m, i) =>
              m.role === "notice" ? (
                <div key={m.id} className="notice">{m.text}</div>
              ) : (
                <div key={m.id} className={`msg ${m.role}${m.failed ? " failed" : ""}`}>
                  {m.pending && !m.text ? <span className="muted">Genie is working…</span> : <Rich text={m.text} />}
                  {m.role === "assistant" && <Trace trace={m.trace} />}
                  {m.offerConfirm && i === lastAssistant && !busy && (
                    <div className="quick">
                      <button onClick={() => send("Yes, place it")}>Yes, place it</button>
                      <button className="ghost" onClick={() => inputRef.current?.focus()}>Change something</button>
                    </div>
                  )}
                </div>
              ))}
            {messages.length === 1 && (
              <div className="quick">
                {EXAMPLES.map((t) => <button key={t} className="ghost" onClick={() => send(t)}>{t}</button>)}
              </div>
            )}
            <div ref={endRef} />
          </div>
          <form className="composer" onSubmit={(e) => { e.preventDefault(); send(input); }}>
            <input ref={inputRef} value={input} onChange={(e) => setInput(e.target.value)} placeholder="What would you like to eat?" disabled={busy} />
            <button disabled={busy || !input.trim()}>Send</button>
          </form>
        </section>

        <aside className="side">
          <section className="card">
            <h2>Your cart</h2>
            {!cart || cart.items.length === 0 ? (
              <p className="muted">Empty</p>
            ) : (
              <>
                <p className="muted">{cart.restaurant?.name}</p>
                <ul className="lines">
                  {cart.items.map((i) => (
                    <li key={i.dishId}><span>{i.qty} × {i.name}</span><span>₹{i.lineTotal}</span></li>
                  ))}
                </ul>
                <div className="total"><span>Total</span><strong>₹{cart.total}</strong></div>
                {cart.etaMinutes != null && <p className="muted">Delivery in about {cart.etaMinutes} min</p>}
                {cart.overBudget && <p className="warn">Above your budget of ₹{cart.budget}</p>}
                {cart.requiresHighValueConfirmation && <p className="warn">Orders above ₹2,000 need an extra confirmation</p>}
              </>
            )}
          </section>

          <section className="card">
            <h2>Your orders</h2>
            {orders.length === 0 && <p className="muted">No orders yet</p>}
            {orders.map((o) => {
              const step = STEPS.indexOf(o.status);
              return (
                <div className="order" key={o.id}>
                  <div><b>{o.restaurant?.name}</b> · ₹{o.total}</div>
                  <div className="muted">{o.items.map((i) => `${i.qty}× ${i.name}`).join(", ")}</div>
                  <div className="steps">
                    {STEPS.map((s, i) => <span key={s} className={o.status !== "CANCELLED" && i <= step ? "done" : ""} />)}
                  </div>
                  <span className={`badge${o.status === "CANCELLED" ? " cancelled" : ""}`}>{label(o.status)}</span>
                  {o.canCancel && <button className="ghost" style={{ marginLeft: 8, padding: "2px 10px" }} onClick={() => cancel(o.id)}>Cancel</button>}
                </div>
              );
            })}
          </section>
        </aside>
      </main>

      {showProfile && (
        <ProfileModal user={user} token={token} onClose={() => setShowProfile(false)} onSaved={onUserChange} />
      )}
    </>
  );
}

export default function App() {
  const [token, setToken] = useState(() => localStorage.getItem("twiggy_token") || "");
  const [user, setUser] = useState(null);
  const [booting, setBooting] = useState(Boolean(localStorage.getItem("twiggy_token")));

  useEffect(() => {
    if (!token) { setBooting(false); return undefined; }
    let off = false;
    (async () => {
      try {
        const u = await api("/profile", { token });
        if (off) return;
        setUser(u);
        api("/chat/reset", { method: "POST", token }).catch(() => { }); // fresh chat on every visit
      } catch {
        localStorage.removeItem("twiggy_token");
        if (!off) { setToken(""); setUser(null); }
      } finally {
        if (!off) setBooting(false);
      }
    })();
    return () => { off = true; };
  }, [token]);

  function onAuthed(t, u) {
    localStorage.setItem("twiggy_token", t);
    setUser(u);
    setToken(t);
  }
  function logout() {
    localStorage.removeItem("twiggy_token");
    setUser(null);
    setToken("");
  }

  if (booting) return <p className="muted" style={{ padding: 20 }}>Loading…</p>;
  if (!token || !user) return <AuthScreen onAuthed={onAuthed} />;
  return <Chat token={token} user={user} onUserChange={setUser} onLogout={logout} />;
}