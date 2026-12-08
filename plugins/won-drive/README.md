# Won Drive for Claude Code

Connects Claude Code (CLI, Claude Desktop Code tab, VS Code, and Mobile) to your [Won Drive](https://drive.won.ai) team workspace with full feature parity alongside Won Code.

## Features

- **Bundled Won Drive MCP connector:** Registers your Drive address with native OAuth 2.1 + PKCE and reuses an existing `claude.ai Won Drive` connection when already present. The default, `https://drive.won.ai/api/mcp`, connects every team a person belongs to: Claude reads and builds pages in the team picked in the panel, and saves each page as a private draft. To limit the connection to one team, set **Drive address** in the plugin's settings to `https://drive.won.ai/api/mcp/team/<Team Name>`.
- **Opens automatically on launch:** For single-team accounts (or when your current repository matches a team in Won Drive), the Won Drive panel opens automatically when Claude starts (`panel: "auto"` by default; switch to `"command"` to open only via `/drive`, or `"off"` to disable).
- **Page building & editing (`drive-build`):** The `drive-build` skill guides Claude through building new Projects and editing existing published Projects using `project_format`, `read_project_source`, `save_project`, and `draft_project` — supporting live tables, numbers, charts, tabs, side-by-side layouts, record collections/boards/calendars, Markdown, notes, and Google/Loom embeds. Every save lands as a private draft or waiting change that the person publishes in Drive.
- **Repository-to-team auto-linking:** Matches the current git remote (`$.session.repo()`) against your teams' listed repositories and stays silent on unlisted personal repositories.
- **Fail-closed team lock:** Locks Claude's Drive MCP tool calls strictly to the active team and denies cross-team calls unless unlocked.
- **Docked team panel, Desktop widget, and AbovePrompt bar:** Displays the team's brand logo, clickable website, Agent avatar & name, month-to-date Shopify net sales & orders (with exact date range and area sparkline), open Roadmap goals with one-click **Add to thread**, recent decisions, connected sources, and Projects. Under the header, a switcher draws one part of the panel at a time: **Data** (sales, Won Code usage), **Work** (goals, decisions), **Chat** (the Team channel), **Projects** and **Sources**. A part the team has nothing in is left out.
- **Team channel in the panel:** When a team has a Team channel in Slack, the panel's Chat part shows its newest messages with dark/light theme-aware contrast, author avatars/initials, Agent tags, message grouping, day dividers with clock timestamps, `(edited)` tags, `@self` mention highlights, rounded attachment pills, safe external `https:` links, a live Agent working indicator, and one-click **Open in Slack** / **Connect Slack** links. Threads open on demand inside a bordered thread card (up to 10 replies) and steady-state polling uses an opaque session cursor and thread delta checks so unchanged threads cost zero extra Slack reads. Single-team users who connected Slack send immediately from the multiline composer; multi-team members can click **Enable chat** once in the Chat tab to approve a plugin-isolated human send session (stored only in plugin-private storage and rejected by `/api/mcp`) so they can chat across every team they collaborate in without giving Claude cross-team send access. Claude reads the channel when asked and never sends to it: the plugin refuses the model's own calls to `post_team_channel`. A sign-in made before version 0.10.0 signs in again to read the channel.
- **Optional staff usage reporting:** When a local Won Drive desktop OAuth token is present, reports completed main-loop turn token counts and hashed thread metadata to Drive.

## Commands

- `/drive` — Open your Won Drive team panel (optionally pass `/drive <Team Name>` if you belong to multiple teams).
- `/drive-build [what to build or edit]` — Build a new Drive page or edit an existing one.

## Setup

1. Install the plugin from the `won-plugins` marketplace:
   ```bash
   claude plugin install won-drive --marketplace wondotai/won-plugins
   ```
2. Sign in when Claude prompts for the Won Drive MCP OAuth connection, then run `/drive` (or open a repository listed under your team in Won Drive).
