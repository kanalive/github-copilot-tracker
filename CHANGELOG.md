# Changelog

## 0.2.0

First public release.

- **Usage tracking** via Copilot's local OpenTelemetry export: requests, input/
  output/cached tokens, model, and estimated cost — stored locally as JSONL.
- **Dashboard**: usage‑over‑time chart with a 7d / 30d / 90d / All range toggle,
  per‑model breakdown, token ↔ amount and USD ↔ credits toggles, status bar.
- **Month run‑rate** — projects end‑of‑month spend at the current pace vs last month.
- **Prompt‑caching deep‑dive** — hit rate, $ saved, $ left on the table.
- **"Why is my context large?"** diagnostic — identifies whether large prompts come
  from conversation history, tool/MCP definitions, or file/workspace context.
- **Deep mode** (opt‑in content capture) — measures the exact token composition.
- **Optimization coach** — ranked, actionable tips with savings estimates.
- **Remote rate card** — model prices are pulled daily from `rate-card.json` in this
  repo; built‑in defaults < remote card < your local `copilotTracker.modelRates`.
- Current model pricing for the GPT‑5.x, Claude 4.5–4.8, and Gemini 2.5/3.x families.
- Multi‑window support, GitHub Enterprise (ghe.com / GHES) quota support, and a
  **Show Diagnostics** command for troubleshooting.
