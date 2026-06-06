# Contributing

Thanks for helping out! The most valuable contributions are **keeping model prices
current** — that's what the rate card is for.

## Updating model prices (the rate card)

Prices live in [`rate-card.json`](rate-card.json). Installed clients pull this file
once a day, so a merged PR reaches everyone without a new release.

### How to submit a price update

1. Edit [`rate-card.json`](rate-card.json).
2. Bump `version` (integer) and set `updated` to today's date (`YYYY-MM-DD`).
3. Open a PR. In the description, **link a source** for each changed price
   (provider pricing page, GitHub Copilot billing docs, etc.).

### Rate-card format

All prices are **USD per 1,000,000 tokens**:

```json
{
  "version": 2,
  "updated": "2026-06-15",
  "currency": "usd",
  "models": {
    "gpt-5.5":       { "input": 5,    "output": 30,   "cacheRead": 0.5,  "cacheWrite": 5 },
    "claude-sonnet": { "input": 3,    "output": 15,   "cacheRead": 0.3,  "cacheWrite": 3.75 }
  }
}
```

- `input` — fresh (uncached) input tokens.
- `output` — completion tokens.
- `cacheRead` — cached input read back (discounted).
- `cacheWrite` — input written to cache (a premium for Anthropic; equal to `input`
  for OpenAI/Google, which don't charge extra to write).

### How keys are matched

A model key matches as a **case-insensitive substring** of the model id Copilot
reports, **longest key first**. So `claude-sonnet` matches `claude-sonnet-4.6`, and
`gpt-5.4` is tried before `gpt-5`. Prefer the most specific key that's still stable
across minor versions (usually the family, e.g. `claude-opus`, not a dated id).

### Validation

Invalid entries are ignored at load time: each price must be a finite number `>= 0`.
A model whose fields are all invalid is dropped. Keep it clean so users get sane numbers.

## Code contributions

```sh
npm install
npm run watch        # build extension + webview, watch
npm test             # unit tests
npm run check-types  # type-check
```

The cost engine, aggregation, normalization, diagnostics, and rate-card logic are
`vscode`-free and unit-tested — please add/adjust tests under `test/` when changing them.

### PR checklist

- [ ] `npm test` passes
- [ ] `npm run check-types` passes
- [ ] Rate-card changes cite a source and bump `version` + `updated`
- [ ] User-facing changes noted in [CHANGELOG.md](CHANGELOG.md)

## Reporting issues

Use the [issue tracker](https://github.com/kanalive/github-copilot-tracker/issues).
For "costs look wrong", please include the model id (from the dashboard's by-model
table) and what price you expected, so we can fix the rate card.
