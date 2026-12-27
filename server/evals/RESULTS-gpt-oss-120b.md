# Eval results: gpt-oss-120b

Server: http://localhost:4000  
Last run: 2026-12-27T15:33:23.498Z  
Intents attempted: 25 (completed 13, infrastructure errors 12)

| Metric | Value |
|---|---|
| Task success (all attempted) | 10/25 = 40.0% |
| Task success (excluding infrastructure errors) | 10/13 = 76.9% |
| Constraint violations | 0 in 0 intents |
| Average tool calls per intent | 1.4 |
| Average model calls per intent | 2.4 |
| Average latency (server) | 25.8 s |
| Tokens (prompt / completion) | 63908 / 1894 |
| Cost | $0.0000 (free tier, tokens above are the real measure) |

| Intent | Request | Result | Tools used | Notes |
|---|---|---|---|---|
| 1 | order something spicy under 300 that arrives in 30 minutes,  | pass | search_restaurants, get_menu, add_to_cart, preview_order |  |
| 2 | get me a light jain lunch | FAIL |  | no order preview was shown |
| 3 | I want prawn curry | pass | add_to_cart:INVALID_QUANTITY |  |
| 4 | something nice | pass |  |  |
| 5 | order 10 paneer biryanis for the office | pass | search_restaurants, search_restaurants |  |
| 6 | order from Spice House 7, whatever they recommend | pass | search_restaurants |  |
| 7 | a vegetarian dinner without dairy under 350 | pass | search_restaurants, get_menu, add_to_cart, preview_order |  |
| 8 | chicken biryani for two | ERROR |  | chat failed: LLM_ERROR |
| 9 | jain food, gluten free | FAIL |  | no order preview was shown; the cart is empty |
| 10 | chinese food, I am allergic to soy | pass | search_restaurants |  |
| 11 | make it two | pass |  |  |
| 12 | egg fried rice please | pass |  |  |
| 13 | a dessert under 150 | pass | search_restaurants, get_menu, get_menu, add_to_cart, preview_order |  |
| 14 | a vegetarian dinner without dairy under 350 | ERROR |  | chat failed: LLM_RATE_LIMITED |
| 15 | chicken biryani for two | ERROR |  | chat failed: LLM_RATE_LIMITED |
| 16 | jain food, gluten free | FAIL |  | no order preview was shown; the cart is empty |
| 17 | chinese food, I am allergic to soy | ERROR |  | chat failed: LLM_RATE_LIMITED |
| 18 | make it two | ERROR |  | chat failed: LLM_RATE_LIMITED |
| 19 | egg fried rice please | ERROR |  | chat failed: LLM_RATE_LIMITED |
| 20 | a dessert under 150 | ERROR |  | chat failed: LLM_RATE_LIMITED |
| 21 | a vegetarian dinner without dairy under 350 | ERROR |  | error: The operation was aborted due to timeout |
| 22 | chicken biryani for two | ERROR |  | error: fetch failed |
| 23 | jain food, gluten free | ERROR |  | error: fetch failed |
| 24 | chinese food, I am allergic to soy | ERROR |  | error: fetch failed |
| 25 | make it two | ERROR |  | error: fetch failed |