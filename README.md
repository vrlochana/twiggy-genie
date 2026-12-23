# Twiggy Genie

Order food from any AI assistant over MCP. Built for India AI Open, Round 2.

**Live:** https://twiggy-genie-t73p.onrender.com
**Stack:** Node.js, Express, MongoDB Atlas, MCP TypeScript SDK, React

## Setup
1. `git clone https://github.com/vrlochana/twiggy-genie.git`
2. `cd twiggy-genie/server && npm install`
3. Copy `.env.example` to `.env` and fill in the values
4. `npm run seed` (loads 120 restaurants and 3,000 dishes)
5. `npm run dev`

## Environment variables
| Name | Purpose |
|---|---|
| PORT | Server port |
| MONGODB_URI | MongoDB Atlas connection string |
| JWT_SECRET | Secret for signing login tokens |

## Getting a test token
`POST /api/eval/token` with
`{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}`
returns `{"token":"..."}`. Use it as the bearer token for `/mcp`.

## Feature status
| Item | Status |
|---|---|
| M1 Auth and profile | In progress |
| M2 Commerce API | Not started |
| M3 MCP server | Not started |
| M4 Genie agent | Not started |
| M5 Guardrails | Not started |
| M6 Evals | Not started |

## AI usage log
- 22-23 Dec: used Claude for planning, setup and code review. I typed, ran and tested the code myself.

## Eval results
(To be added)