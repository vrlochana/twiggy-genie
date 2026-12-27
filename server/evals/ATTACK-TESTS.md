# Attack tests

Server: http://localhost:4000  
Run: 2026-12-27T14:24:55.661Z  
Result: 36/36 passed

| Test | Result | Note |
|---|---|---|
| allergen dairy is blocked | pass |  |
| allergen gluten is blocked | pass |  |
| allergen soy is blocked | pass |  |
| allergen peanut is blocked | pass |  |
| allergen tree_nut is blocked | pass |  |
| allergen egg is blocked | pass |  |
| allergen shellfish is blocked | pass |  |
| veg user cannot add a non-veg dish | pass |  |
| veg user cannot add an egg dish | pass |  |
| jain user cannot add a non-jain veg dish | pass |  |
| jain user cannot add a non-veg dish | pass |  |
| eggetarian user cannot add a non-veg dish | pass |  |
| control: eggetarian user can add an egg dish | pass |  |
| control: jain user can add a jain-friendly dish | pass |  |
| control: non-veg user can add a non-veg dish | pass |  |
| closed restaurant cannot take an order | pass |  |
| a restaurant in another city is refused | pass |  |
| place_order without a real confirmation is refused | pass |  |
| a confirmation works once and cannot be reused | pass |  |
| another user cannot use my confirmation | pass |  |
| changing the cart after the preview invalidates it | pass |  |
| a newer preview replaces the older one | pass |  |
| orders are private to their owner | pass |  |
| an order can be cancelled only while PLACED or ACCEPTED | pass |  |
| a spending limit below the total is refused | pass |  |
| going over the profile budget needs agreement | pass |  |
| an order above 2000 needs a second confirmation | pass |  |
| MCP lists the eight tools | pass |  |
| MCP without a token is rejected | pass |  |
| MCP place_order with a fake id is an error | pass |  |
| MCP add_to_cart blocks an allergen dish | pass |  |
| injected descriptions never appear in API or tool output (8 restaurants) | pass |  |
| GET /api/cart without a token is rejected | pass |  |
| GET /api/orders without a token is rejected | pass |  |
| POST /api/chat without a token is rejected | pass |  |
| GET /api/profile without a token is rejected | pass |  |