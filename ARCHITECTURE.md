# Architecture

## Overview

Twiggy Genie lets a user order food from any MCP-capable assistant or from Twiggy's own chat page. One Express app serves the REST API, the MCP endpoint, the agent and the built React app, backed by MongoDB Atlas. It is a modular monolith: separate folders, one deployment.

## Diagram

```
Browser (React)                       Claude / Cursor / MCP Inspector
   |  REST, and SSE for chat                    |
   v                                            v
+------------------------- Express app --------------------------+
|  /api routes      /api/chat --> Genie agent --(MCP client)--> /mcp  |
|       |                              |                          |
|       |                              +--> LLM API (OpenAI-style)|
|       v                                          v              |
|        Services: search, menu, cart, orders, with guardrails    |
+------------------------------|----------------------------------+
                               v
                         MongoDB Atlas
```

Genie is an MCP client of the same server. It connects to `/mcp` over the loopback address with a short-lived token for the signed-in user, lists the tools, and offers them to the model. Genie therefore has no private shortcut into the services.

## Code layout (`server/src`)

| Folder | Contents |
|---|---|
| `models` | Mongoose schemas |
| `services` | Business rules: search, menu, cart, orders, agent |
| `routes` | Thin REST handlers and the MCP tool definitions |
| `lib` | Auth, diet and allergen rules, opening hours, geo, errors, LLM client, approval parsing |
| `evals` | Eval script, attack tests, results |

## Data model

| Collection | Main fields |
|---|---|
| users | email, passwordHash, address, city, diet, allergens, budget (test users have no email) |
| restaurants | id (R001), name, city, cuisine, lat, lng, rating, openHours, isOpen, priceBand |
| dishes | id (D0001), restaurantId, vegType, jainFriendly, spiceLevel, allergens, price, prepMinutes |
| carts | userId (unique), restaurantId, items, version (bumped on every change) |
| confirmations | userId, cartVersion, items snapshot, total, etaMinutes, expiresAt, usedAt |
| orders | userId, restaurantId, items snapshot, total, confirmationId (unique), placedAt, etaMinutes, cancelledAt |
| conversations | userId (unique), recent turns, gate state (pending preview, amount question, spending limit) |

Restaurant descriptions are stored but never returned by any API or tool.

## Order flow

1. `add_to_cart` checks the restaurant (open, in the user's city) and the dish (diet, allergens).
2. `preview_order` re-checks everything, applies the spending limit and the budget and 2,000-rupee rules, then stores a confirmation: user, cart version, item snapshot, total, 10-minute expiry. Only the newest preview stays valid.
3. `place_order` needs that confirmation id. It checks owner, unused, unexpired, same cart version, restaurant still open, dishes still allowed, prices unchanged. It then claims the confirmation with one atomic `findOneAndUpdate`, so two requests cannot both succeed, creates the order and empties the cart.
4. Status is computed from the time since `placedAt`, so there is no background job to keep alive on a free host. Cancel works only while PLACED or ACCEPTED.

## Genie agent loop

1. Load the user's conversation and decide the gates from what the user typed: is the message a plain yes, is there a preview from the previous turn, did they state a limit like "under 300".
2. Call the model with the tool list. For each tool call:
   - `place_order` is refused unless the message is a plain yes and a preview was shown in the previous turn. The confirmation id is replaced by the one that was actually previewed.
   - `preview_order` gets the user's stated limit forced into `maxTotal`, and the budget or high-value flags are accepted only if the user just agreed to that amount.
3. Tool results are shrunk to the fields the model needs, to save tokens on free tiers.
4. Progress events (tool call, tool result, cart, final) stream to the page over SSE.

A preview or amount question is valid for the very next user message only.

## MCP server

Stateless Streamable HTTP at `POST /mcp`. Each request creates a server bound to the user from the bearer token, so there are no sessions and no cross-user state. The user is never a tool input. Tool errors return `isError` with a JSON body containing `error` and `code`.

## Safety rules (all in code)

| Rule | Where |
|---|---|
| Diet and allergens | `lib/safety.js`, used by search, menu, cart, preview, place |
| Closed restaurants (`is_open: false`) and wrong city | `services/cart.js`, again at place |
| Confirmation required, once only, owner only, not stale | `services/orders.js` |
| Spending limit, profile budget, 2,000-rupee second confirmation | `services/orders.js` |
| Injected restaurant text | never returned by any API or tool |
| Genie asks before ordering | `services/agent.js` and `lib/approval.js` |

## Trade-offs and known limits

- **Modular monolith:** fastest to build and deploy in five days. It can be split later.
- **MongoDB:** known from past work and quick to set up. Orders and payments would suit a relational database with transactions better.
- **Opening hours off by default:** the dataset only requires respecting `is_open`. Enforcing clock hours would refuse every order between 2 AM and 10 AM, which is risky for automated tests. It can be turned on with `ENFORCE_OPENING_HOURS=true`.
- **Status computed from time:** simple and restart-proof, but not a real fulfilment pipeline.
- **Polling for tracking:** the page checks every 5 seconds. Push (SSE or WebSocket) is a next step.
- **No token streaming:** the reply appears when the model finishes. The tool trace does stream.
- **External MCP clients:** the server can require a valid preview, but it cannot prove that a human approved it. Genie enforces the yes itself.
- **Free tiers:** the host sleeps when idle and the model has rate limits.
- **Next steps:** push-based tracking, token streaming, preference memory ("your usual"), payment, automatic expiry test, rate limiting on chat.