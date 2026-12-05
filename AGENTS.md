# Project engineering guidance

This is a read-only OpenCode history CLI and server plugin, not a general context-management
framework. Use `README.md` and `docs/specs/context-query-tool.md` for current
contracts; `CONTEXT.md` contains historical, version-specific investigation notes.

## Ownership and placement

- `src/cli.js` owns arguments and user-facing command errors.
- `src/query-options.js` owns shared option validation, defaults, database-path
  resolution, and schema-discovery SQL.
- `src/query-process.js` owns child execution, response buffering, and deadlines.
  The CLI waits synchronously; the plugin waits asynchronously and supports
  cancellation. The child-process boundary is necessary to kill
  synchronous SQLite work; do not replace it with an in-process timer.
- `src/plugin.js` owns OpenCode tool/skill registration and history permissions.
  Never import `query.js` into the plugin host; use an explicit Node child.
- `src/query-runner.js` is the internal process entry point. Pass only the query,
  database path, and requested output options across stdin. Keep it thin.
- `src/query.js` owns SQL admission, SQLite authorization, connection lifetime,
  and incremental reads. All production database reads go through this gate.
  Keep read-only, defensive-mode, and restricted-table protections intact.
- `src/serialize.js` owns output formats, value encoding, the response budget,
  and continuation metadata. Extend its existing format list and renderer;
  do not duplicate format policy in callers or budget individual rows separately.
- `src/transcript.js` owns supported speaker roles and transcript headings.
  Reuse its role predicate instead of maintaining another role list.

## Changing behavior

- Preserve CLI flags and errors, exported APIs, output envelopes, clipping
  coordinates, and relative `nextOffset` semantics. Keep iteration lazy and
  reserve space for both clipping and omitted-row metadata.
- Keep cohesive behavior in its existing owner. A new module must encapsulate
  a demonstrated responsibility, not merely forward calls or rename data.
- Prefer Node and SQLite capabilities over new dependencies. Do not add search
  indexes, adapters, or configuration for hypothetical consumers.
- Use generated synthetic history only. Fixture readers import
  `test/support/synthetic-fixture.js` directly, not the CLI process helper.
- Run `npm test` and `git diff --check`. For serialization changes, retain the
  format/budget sweep and early-stop tests; for query changes, retain mutation
  rejection and deadline coverage. Test observable contracts, not helper layout.
