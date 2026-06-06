# Installation & Setup

A quick-start guide. For full docs see the [README](README.md).

## 1. Install the extension

### Option A — prebuilt VSIX (recommended)

1. Go to **[Releases](https://github.com/kanalive/github-copilot-tracker/releases)** and download the latest `github-copilot-tracker-vX.Y.Z.vsix`.
2. Install it:
   ```sh
   code --install-extension github-copilot-tracker-vX.Y.Z.vsix
   ```
   Or in VS Code: **Extensions** view → `…` → **Install from VSIX…**.
3. Reload VS Code.

### Option B — build it yourself

```sh
git clone https://github.com/kanalive/github-copilot-tracker.git
cd github-copilot-tracker
npm install
npx @vscode/vsce package --no-dependencies
code --install-extension github-copilot-tracker-*.vsix
```

## 2. Turn on usage tracking

1. Run **Copilot Tracker: Enable Telemetry** from the Command Palette (`Ctrl/Cmd+Shift+P`).
2. **Reload the window** when prompted (so Copilot Chat starts exporting usage).
3. Use Copilot **Chat** or **agent** — today's usage appears in the **status bar** (bottom-right). **Click it to open the dashboard.**

   ![Status bar item — click to open the dashboard](screenshots/statusbar.jpg)

4. You can also open it from the Command Palette: **Copilot Tracker: Open Dashboard**.

![Dashboard](screenshots/dashboard.jpg)

> Inline code completions are free and produce no token data — only Chat/agent requests are tracked.

## 3. (Optional) Deep mode

Run **Copilot Tracker: Enable Deep Mode** to measure the exact prompt composition
(tool definitions vs system prompt vs history vs this turn). Captured content stays
on your machine.

## Requirements

- VS Code **1.90+** with **GitHub Copilot Chat** (VS Code 1.119+ recommended).

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| Dashboard stays empty after chatting | Run **Show Diagnostics**. If "Requests received" is 0, re-run **Enable Telemetry** and reload. |
| `Port 4318 already in use` (one window) | Another VS Code window owns the receiver — that's fine, this window shows shared data. If no other window, change `copilotTracker.receiverPort` and reload. |
| No quota/credits card | It's best-effort. Set `copilotTracker.githubApiBaseUrl` for GitHub Enterprise, or provide a token via **Set GitHub Token**. |
| Costs look off | Prices are estimates. Override per model with `copilotTracker.modelRates`, or check the [rate card](rate-card.json). |

See **Copilot Tracker: Show Diagnostics** for a full status report.
