# Architecture

## Overview
Twiggy Genie lets a user order food from any MCP-capable AI assistant or from
Twiggy's own chat. One Express app serves the REST API, the MCP endpoint and
the web app, backed by MongoDB Atlas.

## Diagram
```
React web app                 Claude / Cursor / MCP Inspector
  | REST + chat stream                  |
  v                                     v
+-------------------- Express app ------------------------+
| REST routes    Genie agent --MCP client--> /mcp         |
|      |              |                        |          |
|      |              +--> LLM API             |          |
|      v                                       v          |
|          Services + guardrails + order status           |
+---------------------------|-----------------------------+
                            v
                      MongoDB Atlas
```

## Data model
| Collection | Main fields |
|---|---|
| users | email, passwordHash, address, diet, allergens, budget, city |
| restaurants | id (R001), name, city, cuisine, lat, lng, rating, openHours, isOpen |
| dishes | id (D0001), restaurantId, vegType, jainFriendly, spiceLevel, allergens, price, prepMinutes |
| carts | userId (unique), restaurantId, items, version |
| confirmations | userId, cartVersion, items snapshot, total, expiresAt, usedAt |
| orders | userId, restaurantId, items snapshot, total, confirmationId (unique), placedAt, etaMinutes |

## Safety rules (enforced in code, not in the prompt)
- Diet and allergen checks at add-to-cart, preview and place.
- Closed restaurants cannot take orders.
- place_order requires a valid, unexpired, unused confirmation id from preview_order.
- Orders above 2,000 rupees need a second explicit confirmation.
- Restaurant descriptions are treated as data and never shown to the model as instructions.

## Trade-offs
- Modular monolith: fastest to build and deploy in five days.
- Order status is computed from elapsed time, not from a background job.
- Known limit: an external MCP client calls tools directly, so the server can
  require a valid preview but cannot prove a person approved it.