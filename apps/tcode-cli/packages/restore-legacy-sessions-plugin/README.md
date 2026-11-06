# Restore Legacy Sessions Plugin

TCode official plugin for restoring old ACP-era TCode session snapshots into the new task index and CLI session DB.

This plugin is bundled as `restore-legacy-sessions@tcode-plugins-official` and is disabled by default. Enable it only when you need to inspect or restore old session data.

## Enable

```sh
tcode plugins enable restore-legacy-sessions
```

Or inside a TCode session:

```text
/plugins enable restore-legacy-sessions
```

Changes apply to new sessions. After enabling, use:

```text
/restore-legacy-sessions
```

## Data Boundaries

- Default source: `~/.tcode/v2/sessions`
- Task index destination: `~/.tcode/v2/tasks-index.sqlite`
- CLI session DB destination: `~/.tcode/cli/db/db.sqlite`

The restore scripts create timestamped DB backups before writing. Restored ACP-era conversations are persisted as normal `glm` TCode Agent history and do not write `migration_source`.

The snapshot's explicit `meta.workspaceIdentity` is preserved as the CLI session identity. Without it, `session.workspace_id` stays empty and normal local path ownership applies. The snapshot parent directory is a historical layout identifier, not a workspace identity. Legacy project IDs remain source data; the normal SessionStore owns project identity migration and safe runtime recovery. Restore does not import execution-state or full-access authorization entries.

## Development

This is a skill-only / command-only plugin. It has no MCP server and no build step.
