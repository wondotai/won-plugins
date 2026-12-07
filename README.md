# Won Plugins

First-party plugins and mods for [Won Drive](https://drive.won.ai) across agent harnesses.

## Included Plugins

- **`won-drive`** (`plugins/won-drive`): Connects Claude Code (CLI, Claude Desktop Code tab, VS Code, and Mobile) to your Won Drive team — bundling the Drive MCP connector, automatic repository-to-team matching, a fail-closed team lock, a docked team panel & Desktop widget (MTD Shopify sales + sparkline, Roadmap goals with one-click **Add to thread**, recent decisions, connected sources, Projects, and Ask the Agent), an `AbovePrompt` summary bar when collapsed, and optional staff coding usage reporting.

## Install in Claude Code

```bash
claude plugin marketplace add wondotai/won-plugins
claude plugin install won-drive@won-plugins
```

## Local Development

```bash
# Run locally without reinstalling (hot-reload inside Claude with /reload-plugins)
claude --plugin-dir ./plugins/won-drive

# Run unit & multi-surface UI tests
claude plugin test ./plugins/won-drive

# Validate manifest, hooks, and static capability footprint
claude plugin validate ./plugins/won-drive
```

## License

MIT
