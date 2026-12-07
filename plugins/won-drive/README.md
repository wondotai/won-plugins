# Won Drive for Claude Code

Connects Claude Code (CLI, Claude Desktop Code tab, VS Code, and Mobile) to your [Won Drive](https://drive.won.ai) team workspace with full feature parity alongside Won Code.

## Features

- **Bundled Won Drive MCP connector:** Registers your Drive address with native OAuth 2.1 + PKCE and reuses an existing `claude.ai Won Drive` connection when already present. The default, `https://drive.won.ai/api/mcp/my-team`, connects a person's one team and lets Claude save draft pages there. A person with several teams sets **Drive address** in the plugin's settings to `https://drive.won.ai/api/mcp` (reads every team) or `https://drive.won.ai/api/mcp/team/<Team Name>` (one team, with drafts).
- **Opens automatically on launch:** For single-team accounts (or when your current repository matches a team in Won Drive), the Won Drive panel opens automatically when Claude starts (`panel: "auto"` by default; switch to `"command"` to open only via `/drive`, or `"off"` to disable).
- **Page building & editing (`drive-build`):** The `drive-build` skill guides Claude through building new Projects and editing existing published Projects using `project_format`, `read_project_source`, `save_project`, and `draft_project` — supporting live tables, numbers, charts, tabs, side-by-side layouts, record collections/boards/calendars, Markdown, notes, and Google/Loom embeds. Every save lands as a private draft or waiting change that the person publishes in Drive.
- **Repository-to-team auto-linking:** Matches the current git remote (`$.session.repo()`) against your teams' listed repositories and stays silent on unlisted personal repositories.
- **Fail-closed team lock:** Locks Claude's Drive MCP tool calls strictly to the active team and denies cross-team calls unless unlocked.
- **Docked team panel, Desktop widget, and AbovePrompt bar:** Displays the team's brand logo, clickable website, Agent avatar & name, month-to-date Shopify net sales & orders (with exact date range and area sparkline), open Roadmap goals with one-click **Add to thread**, recent decisions, connected sources, and Projects.
- **Optional staff usage reporting:** When a local Won Drive desktop OAuth token is present, reports completed main-loop turn token counts and hashed thread metadata to Drive.

## Commands

- `/drive` — Open your Won Drive team panel (optionally pass `/drive <Team Name>` if you belong to multiple teams).
- `/drive-build [what to build or edit]` — Build a new Drive page or edit an existing one.

## Setup

1. Install the plugin from the `won-plugins` marketplace:
   ```bash
   claude plugin marketplace add wondotai/won-plugins
   claude plugin install won-drive@won-plugins
   ```
2. Sign in when Claude prompts for the Won Drive MCP OAuth connection, then run `/drive` (or open a repository listed under your team in Won Drive).
