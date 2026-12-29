# Gitea Browser

Browse and manage pull requests, issues, diffs, checks, and project boards from a self-hosted Gitea server inside Paseo.

## What it does

- Adds a Gitea screen, sidebar entry, workspace panel (including Explorer), and Settings screen written in cross-platform React Native UI.
- Displays pull requests and issues with query syntax filtering (`is:pr`, `is:open`, `author:@me`, `review-requested:@me`, `reviewed-by:@me`, `mentions:@me`, `draft:true`, `label:...`, `repo:...`), filter modal, pagination, and read-only repository project boards.
- Opens pull request and issue detail views with Markdown rendering, review verdicts, inline review file paths, CI checks, comments, reviews, merges (including auto-merge and branch deletion), close/reopen, and editable reviewers, assignees, and labels.
- Launches Paseo agents directly through the Paseo SDK on any online host, either in an existing workspace or in a new Git worktree branched off a registered project, storing Gitea metadata on the workspace.
- Contributes native Paseo integrations: composer attachment source for Gitea PRs and issues, workspace row badge, composer pill linking back to the task detail view, `/gitea` workspace slash command, `Mod+Alt+G` and `Mod+F` shortcuts, and Gitea Light and Gitea Dark themes.

## How it works

The plugin splits into a React Native client bundle running in Paseo apps and a Node backend running on each daemon host. The backend performs all Gitea REST API requests over HTTPS, validates TLS certificates using Node defaults plus operating system CA certificates, and refuses HTTP redirects. Avatars are fetched by the backend without the authorization token and only from the configured Gitea origin.

## Setup

The plugin automatically discovers Gitea accounts on each daemon host with no manual token form:

1. Sign in with the Gitea `tea` CLI on the daemon host (for example `tea login add --name gitea --url https://git.example.com --token <YOUR_TOKEN>`).
   - macOS: `~/Library/Application Support/tea/config.yml`
   - Linux / XDG: `$XDG_CONFIG_HOME/tea/config.yml` or `~/.config/tea/config.yml`
   - Windows: `%APPDATA%\tea\config.yml` or `~/.config/tea/config.yml`
2. Alternatively, set `GITEA_TOKEN_<HOST>` (to supply or override a token for a `tea` login host) or both `GITEA_URL` (HTTPS) and `GITEA_TOKEN`.
3. Optionally configure a host-level default repository (`owner/repo`) and active login in Settings > Plugins > Gitea Browser. Inside a workspace panel, the plugin detects the repository automatically from the workspace's Git remote URL.

Token requirements:
- Read-only browsing requires read access for repositories, issues, and user profile.
- Write actions (comments, reviews, merges, new issues, and metadata edits) require repository and issue write permissions plus user read permission.

Supported versions: Paseo `>=0.23.0` on desktop, web, iOS, and Android.

## Data, permissions, and limits

- Credentials are read-only from the daemon host's `tea` CLI configuration or environment variables (`GITEA_TOKEN_<HOST>`, `GITEA_URL` / `GITEA_TOKEN`). The plugin does not store tokens itself, never logs tokens, and never sends tokens to client apps.
- View preferences (active tab, selected repository, queries, last agent launch target) are stored on each client device via Paseo device settings. The optional default repository is stored on the host via Paseo host settings.
- Data is sent only to the HTTPS Gitea URL you configure.
- Attachment search RPCs require the `workspace.read` permission; other RPCs use the default `daemon.manage` permission.
- Gitea only supports filtering reviewers for the authenticated user (`@me`). Client-side filters such as `draft:` and `is:merged` inspect at most 500 items and display a partial-results warning if more exist.
- Inline review comments can be read in the conversation thread, but creating new inline diff comments is not supported.
- Threads keep up to 60 recent remarks.
