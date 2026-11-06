---
name: tcode-configuration-guide
description: Use when configuring TCode's extension resources (MCP servers, slash commands, skills, hooks, and plugins) or instruction files such as AGENTS.md in the TCode client. Explains where each resource is configured at the user and workspace scope, the discovery order, precedence, and merge rules, plus guidance on which location to choose. Use when someone asks how to add an MCP server, command, skill, hook, plugin, or AGENTS.md instructions, where a configuration file lives, why a configuration is not taking effect, or needs routing to a specific diagnostic skill.
---

# TCode Configuration Guide

TCode supports five types of extension resources, plus AGENTS.md instruction files. This skill is the **map**: it tells you where each resource is configured and how conflicts are resolved. For "something is not working, how do I fix it," follow the routing to the `diagnosing-*` skills at the end.

## How things are configured

There are two ways to work with configuration in the TCode client, and this plugin serves both:

- **A person** manages resources through the client's graphical interface — **Settings → Plugin Management**, **Settings → Skills**, **Settings → Subagents**, **Settings → MCP**, and the **`/` menu** in the input box.
- **An agent** repairs configuration by reading and editing the underlying files directly with its file tools. The locations and rules below are what an agent uses to find the right file and field.

## Scopes and the main configuration files

- **User scope** — lives under your home directory and applies to every workspace.
- **Workspace scope** — lives inside a repository and applies only to that project; can be shared with a team through version control.
- **User configuration file**: `~/.tcode/cli/config.json`. Holds MCP servers, hooks, plugin enable/disable state, and skill/command disable overrides.
- **Workspace configuration file**: `<repo>/.tcode/config.json` (or `<repo>/tcode.json`).
- **User instruction file**: `~/.tcode/AGENTS.md`. Applies as default instructions for every workspace.
- **Workspace instruction file**: `<repo>/AGENTS.md`. Applies only to that project; the current workspace path is searched upward until the project root.

## The five resources at a glance

| Resource | Form | User scope | Workspace scope | Conflict rule |
|---|---|---|---|---|
| **Skills** | Directory + `SKILL.md` | `~/.tcode/skills/`, `~/.agents/skills/` | `<repo>/.tcode/skills/`, `<repo>/.agents/skills/` | Identity is the file path; on load the **first same-named skill wins** (user scope has priority) |
| **Commands** | `.md` file | `~/.tcode/commands/`, `~/.agents/commands/` | `<repo>/.tcode/commands/`, `<repo>/.agents/commands/` | Deduplicated by normalized command name; **first match wins** (user scope overrides workspace), the loser is ignored |
| **MCP** | JSON object | `~/.tcode/cli/config.json` → `mcp.servers` (fallback `~/.agents/mcp.json` → `mcpServers`) | `<repo>/.tcode/config.json` → `mcp.servers` (fallback `<repo>/.agents/mcp.json` → `mcpServers`) | **User overrides workspace** for a same-named server; connection follows enabled state and the existing source-trust decision |
| **Hooks** | `hooks.json` / config object | `~/.tcode/cli/config.json` → `hooks` | `<repo>/.tcode/config.json` → `hooks` | Configuration-file hooks require `hooks.enabled: true`; plugin hooks are appended |
| **Plugins** | Directory + `plugin.json` | Installed from a marketplace; enable/disable state stored in `~/.tcode/cli/config.json` | — | A plugin contributes skills, commands, hooks, MCP servers, and agents |
| **Instructions** | `AGENTS.md` file | `~/.tcode/AGENTS.md` | `<repo>/AGENTS.md` | User default instructions load first, then workspace instructions load later so the workspace can narrow or override broad defaults |

> Note: `.agents/mcp.json` is a **compatibility fallback** for MCP. Within each scope the client reads `.tcode` first; only if that scope has no MCP servers does it fall back to `.agents/mcp.json` (which uses a top-level `mcpServers` key, whereas `.tcode` uses nested `mcp.servers`).

## Instructions / AGENTS.md: merge order

`AGENTS.md` is not a skill, command, hook, MCP server, or plugin. It is the instruction file TCode loads into the model context for broad behavior rules.

- **User scope**: `~/.tcode/AGENTS.md`. Use this for personal defaults that should apply in every workspace, such as preferred language, review style, or local workflow conventions.
- **Workspace scope**: `<repo>/AGENTS.md`. Use this for repository-specific rules that should be shared with the project, such as architecture boundaries, logging rules, testing requirements, and commit/MR policy.
- **Resolution**: TCode searches for the workspace `AGENTS.md` from the current working directory upward until the detected project root. The user default file is resolved from the user's home directory.
- **Merge order**: when both files exist, TCode injects `~/.tcode/AGENTS.md` first, then the resolved workspace `AGENTS.md`. Workspace instructions appear later, so they can narrow or override broad user defaults for that repository.
- **Migration and creation**: onboarding can copy existing user memory from `~/.claude/CLAUDE.md` into `~/.tcode/AGENTS.md`. The built-in `/init` command targets the current workspace `AGENTS.md`, creating or updating repository instructions instead of editing the user default file.

## Skills and commands: discovery order (identical)

Locations are scanned in this order (earlier locations take precedence):

1. Explicitly configured roots
2. User `~/.tcode/skills` (or `commands`)
3. User `~/.agents/skills`
4. Workspace `.tcode/skills` (from the current directory up to the repository root; every level counts)
5. Workspace `.agents/skills`
6. Enabled **plugin** roots (lowest precedence)

Within a level, `.tcode` is scanned before `.agents`. A deeper working-directory location takes precedence over a repository-root location.

- **Skills merge**: identity is the file path, so same-named skills at different paths are **all discovered**, but only the first in discovery order is loaded — higher-precedence copies shadow the rest.
- **Commands merge**: the key is the normalized command name, and the **first match wins**; duplicates are ignored. Nested directories join into the name with a colon: `review/code.md` becomes `/review:code` (not `/review/code`).

## MCP: merge and auto-connect

- **Override order** for a same-named server: CLI override → environment → user → workspace → system defaults. In short, **user overrides workspace**. Plugin-provided servers form the base layer and are overridden by explicit configuration.
**Connection and trust**: enabled configuration and source trust are separate conditions. Inspect Settings → MCP for the actual connected, disabled, failed or untrusted state. Do not treat opening a workspace or enabling a plugin as permission to bypass a trust decision. Approve only the intended server through the existing trust flow.

## Hooks: essentials

- Supported events (exactly seven): `SessionStart`, `UserPromptSubmit`, `PreToolUse`, `PermissionRequest`, `PostToolUse`, `PostToolUseFailure`, `Stop`.
- **Configuration-file hooks must set `hooks.enabled: true`** to run (disabled by default). When any plugin contributes a hook, the hook runner is enabled automatically.

## Plugins: essentials

- Managed in **Settings → Plugin Management** (the **Installed** and **Discover** tabs). A plugin directory carries a manifest at `.tcode-plugin/plugin.json` (the compatibility names `.claude-plugin/` and `.codex-plugin/` are also recognized). The minimal manifest requires only `name` (matching `^[a-z0-9][a-z0-9._-]{0,127}$`).
- Component fields: `commands`, `skills`, `hooks`, `mcpServers`, `agents` (each may be a directory name, an array, or inline). The fields `channels`, `lspServers`, `outputStyles`, and `settings` are recorded but not executed.
- Enable/disable state is stored under `plugins` in `~/.tcode/cli/config.json`. A built-in plugin can be disabled but not uninstalled.
- Marketplaces can be added (via the **`+`** button on the Discover tab) from a GitHub repository, a Git URL, a local directory, or a file.

## Choosing where to configure

- Personal, used across projects → user scope (`~/.tcode/...` or `~/.agents/...`).
- Team- or project-shared, versioned with the repository → workspace scope (`<repo>/.tcode/...` or `.agents/...`).
- Shared with other coding agents that read `~/.agents/skills/` → put skills there; to override a same-named skill only inside TCode, use `.tcode/skills/`.
- Personal default instructions → `~/.tcode/AGENTS.md`; repository-specific instructions → `<repo>/AGENTS.md`. If both exist, keep broad preferences in the user file and project rules in the workspace file.
- MCP servers → user configuration for personal servers, or workspace configuration to share with a team; both scopes retain their existing trust and enable conditions. Do not approve a workspace server without reviewing its command, arguments, environment and endpoint.
- Secrets → never commit them to version control; use environment variables or local settings.

## When something is wrong — route to a diagnostic skill

When a configuration is read but has no effect, or reports an error, load the matching skill. Each provides a symptom → cause → check → fix workflow, covering both what to click in the client and which file and field an agent should edit:

- MCP server not connecting, tools missing, untrusted, or timing out → **`diagnosing-mcp`**
- A skill is not discovered, not triggering, shadowed, or disabled → **`diagnosing-skills`**
- A `/command` is missing, overridden, has a frontmatter error, or arguments do not substitute → **`diagnosing-commands`**
- A hook does not trigger, its matcher does not match, its script is not executable, or it blocks unexpectedly → **`diagnosing-hooks`**
- A plugin is not listed, fails to install, has missing components, or is not enabled → **`diagnosing-plugins`**
