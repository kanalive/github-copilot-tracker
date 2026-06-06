# Copilot Usage Tracker

[![CI](https://github.com/kanalive/github-copilot-tracker/actions/workflows/ci.yml/badge.svg)](https://github.com/kanalive/github-copilot-tracker/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

A VS Code extension that tracks your daily **GitHub Copilot** usage — requests, input/output/cached tokens, the model used, and **estimated cost** — and turns it into charts, a prompt‑caching deep‑dive, an end‑of‑month run‑rate projection, and a token‑optimization coach.

Everything runs **locally**. Your prompts and usage never leave your machine (see [Data & privacy](#data--privacy)).

> Since **June 1, 2026** Copilot bills on token usage (1 AI Credit = $0.01). This extension helps you see where the tokens — and the money — go.

![Dashboard — usage-over-time with range toggle, end-of-month run-rate projection, and per-model breakdown](screenshots/dashboard.jpg)

![Insights — prompt-caching deep-dive, the "Why is my context large?" diagnostic (deep mode), and the optimization coach](screenshots/insights.jpg)

## Features

- **Daily usage tracking** — requests, input/output/cached‑read/cached‑write tokens, and model, per request.
- **Cost estimation** — computed from a model rate table, shown in USD or GitHub AI Credits.
- **Charts** — usage over time with a **7d / 30d / 90d / All** range toggle, per‑model breakdown, and a **token ↔ amount** toggle.
- **Month run‑rate** — projects your end‑of‑month spend at the current pace, against last month.
- **Prompt‑caching deep‑dive** — cache hit rate, $ saved, and $ left on the table.
- **"Why is my context large?"** — diagnoses whether big prompts come from conversation history, tool/MCP definitions, or file/workspace context, and suggests fixes.
- **Optimization coach** — ranked, actionable tips with rough savings estimates.
- **Live status bar** — today's tokens/cost at a glance.

## How it works

Copilot Chat can export OpenTelemetry (OTel) spans that include per‑request token counts. This extension:

1. Runs a **local OTLP/HTTP receiver** on `127.0.0.1` (no data leaves your machine).
2. Points Copilot's exporter at it via a one‑time guided command.
3. Normalizes each span into a usage event, stores it as append‑only JSONL, and computes cost from a model rate table.

> Token data covers **Chat & agent** requests (the billed ones). Inline code completions are free and don't emit token data.

## Requirements

- **VS Code 1.90+** with **GitHub Copilot Chat** (the OTel export feature shipped in recent Copilot Chat builds; VS Code 1.119+ recommended).
- Works on github.com and **GitHub Enterprise (ghe.com / GHES)** — see the `githubApiBaseUrl` setting for the quota card.

## Installation

This extension is **not on the VS Code Marketplace**. Install it one of two ways (see [INSTALL.md](INSTALL.md) for a quick-start).

### Option A — install a prebuilt VSIX (recommended)

1. Download the latest `github-copilot-tracker-<version>.vsix` from the repo's **[Releases](https://github.com/kanalive/github-copilot-tracker/releases)**.
2. Install it:
   ```sh
   code --install-extension github-copilot-tracker-<version>.vsix
   ```
   …or in VS Code: **Extensions** panel → `…` menu → **Install from VSIX…**.
3. Reload VS Code.

### Option B — build from source

```sh
git clone https://github.com/kanalive/github-copilot-tracker.git
cd github-copilot-tracker
npm install
npm run compile         # build once  (or: npm run watch)
```
Then press **F5** to launch an Extension Development Host, or package your own VSIX:
```sh
npx @vscode/vsce package --no-dependencies
code --install-extension github-copilot-tracker-*.vsix
```

## Getting started

1. After install, run **Copilot Tracker: Enable Telemetry** (or accept the first‑run prompt), then **reload the window** when asked. This points Copilot Chat's OTel exporter at the local receiver.
2. Use Copilot **Chat** or **agent** normally. Today's usage appears in the **status bar** (bottom‑right).
3. **Click the status‑bar item** to open the dashboard — or run **Copilot Tracker: Open Dashboard** from the Command Palette.

![Status bar item — click to open the dashboard](screenshots/statusbar.jpg)

No live Copilot yet? Run **Copilot Tracker: Simulate Event** a few times to populate the dashboard with synthetic data.

### Optional: Deep mode (measure prompt composition)

Run **Copilot Tracker: Enable Deep Mode** to turn on Copilot content capture. The "Why is my context large?" panel then shows a **measured** breakdown (tool definitions vs system prompt vs history vs this turn) instead of an inferred cause. Captured content is parsed locally and never leaves your machine.

### Multiple windows

Only one VS Code window binds the receiver; other windows read the same shared data and refresh automatically. This is expected — no configuration needed.

## Commands

| Command | Description |
| --- | --- |
| Copilot Tracker: Open Dashboard | Charts, model table, caching, context, coach |
| Copilot Tracker: Enable Telemetry | Point Copilot's OTel exporter at the local receiver |
| Copilot Tracker: Enable Deep Mode | Opt‑in content capture to measure prompt composition |
| Copilot Tracker: Update Rate Card Now | Pull the latest model prices immediately |
| Copilot Tracker: Toggle Tokens / Amount | Switch the status‑bar/display unit |
| Copilot Tracker: Refresh | Re‑poll GitHub quota |
| Copilot Tracker: Export Usage Data (JSON) | Dump all recorded events + tool calls |
| Copilot Tracker: Set GitHub Token (PAT) | Optional token for the quota/credits card |
| Copilot Tracker: Show Diagnostics | Receiver state, settings, rate‑card status, likely issues |
| Copilot Tracker: Clear All Usage Data | Delete the local store |
| Copilot Tracker: Simulate Event (dev) | Inject synthetic events for testing |

## Settings

| Setting | Default | Description |
| --- | --- | --- |
| `copilotTracker.receiverPort` | `4318` | Local OTLP receiver port (127.0.0.1) |
| `copilotTracker.defaultUnit` | `amount` | `tokens` or `amount` |
| `copilotTracker.currency` | `usd` | `usd` or `credits` (1 credit = $0.01) |
| `copilotTracker.rateCardUrl` | project card | Public JSON rate card URL, pulled daily (see below) |
| `copilotTracker.rateCardAutoUpdate` | `true` | Pull the rate card on startup and once a day |
| `copilotTracker.modelRates` | `{}` | Your local price overrides (always win) |
| `copilotTracker.expensiveModels` | premium models | Models the coach flags for downshifting |
| `copilotTracker.coach.savingsMultipliers` | tuned defaults | Coach savings‑estimate factors |
| `copilotTracker.quotaRefreshSeconds` | `300` | Quota poll interval |
| `copilotTracker.githubApiBaseUrl` | `https://api.github.com` | API base for quota; set for GHE |
| `copilotTracker.statusBar.enabled` | `true` | Show today's usage in the status bar |

## Pricing & the rate card

Costs are **estimates** derived from a model rate table (USD per 1,000,000 tokens). Prices come from three layers, each overriding the one before:

```
built‑in defaults  <  remote rate card (this repo, pulled daily)  <  your copilotTracker.modelRates
```

- **Remote rate card** — by default the extension pulls [`rate-card.json`](rate-card.json) from this repository once a day, so prices stay current without a new release. Disable with `copilotTracker.rateCardAutoUpdate: false`, or point `copilotTracker.rateCardUrl` at your own card.
- **Local overrides** — set `copilotTracker.modelRates` to pin or change any model's price (partial overrides are fine). See [`model-rates.example.jsonc`](model-rates.example.jsonc).

**Spotted a stale price?** Open a PR editing [`rate-card.json`](rate-card.json) — every installed client picks it up within a day.

## Data & privacy

- Usage events and tool calls are stored as **append‑only JSONL** in the extension's global storage, on your machine only.
- The **only** outbound network calls are: (1) the daily rate‑card fetch from GitHub, and (2) the optional Copilot quota lookup if you provide a token / use your GitHub session. Disable the rate‑card fetch by clearing `copilotTracker.rateCardUrl`.
- **Deep mode** captures prompt content into the local OTel spans so the extension can measure composition; that content is parsed locally and never transmitted.
- Use **Export Usage Data** to inspect everything stored, or **Clear All Usage Data** to wipe it.

## Development

```sh
npm install
npm run watch        # build extension + webview, watch
npm test             # unit tests (normalize, cost engine, context diagnostic, rate card)
npm run check-types  # type-check
```

Architecture: a local OTLP receiver → span normalizer → JSONL store → aggregator → (status bar / webview dashboard / coach). The cost engine, aggregation, diagnostics, and rate‑card logic are `vscode`‑free and unit‑tested.

## Contributing

Issues and PRs welcome — especially **rate-card updates** ([`rate-card.json`](rate-card.json))
when provider prices change. See [CONTRIBUTING.md](CONTRIBUTING.md) for the rate-card
format, how model keys are matched, and the PR checklist.

## Disclaimer

Cost figures are **estimates** based on public provider list prices and may differ from your actual GitHub bill. This project is not affiliated with GitHub or Microsoft.

## License

[MIT](LICENSE)
