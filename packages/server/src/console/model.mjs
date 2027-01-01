// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-28 10:52 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R2 — pure model of the console (no React, no network): route ⇄ hash, the four states (o7),
//   locked buttons with a reason, rows of o2 / o4 / o5 / o6, console words (en default, vi). Tested in node (packages/server/test/ob08-console.test.mjs).

/** Console words. English is the default (Q1); Vietnamese through the same keys. */
export const MSG = {
  en: {
    title: 'Open Backend console', tenant: 'tenant {t}', signOut: 'Sign out', lang: 'Tiếng Việt',
    'nav.data': 'Data', 'nav.access': 'Access', 'nav.instance': 'Instance',
    'nav.collections': 'Collections', 'nav.modules': 'Modules', 'nav.users': 'Users', 'nav.roles': 'Roles', 'nav.rules': 'Rules', 'nav.settings': 'Settings', 'nav.api': 'API (OpenAPI)',
    'col.title': 'Collections', 'col.find': 'Find a collection',
    'col.hint': 'Every collection a module declares with defineEntity and you may read. Source: GET /api/v1/meta/entities (filtered by your read permission; collections of a switched-off module are not listed).',
    'col.h.collection': 'Collection', 'col.h.module': 'Module', 'col.h.fields': 'Fields', 'col.h.lifecycle': 'Lifecycle', 'col.h.perm': 'Read / write permission', 'col.h.http': 'HTTP', 'col.h.open': 'Open', 'col.h.rows': 'Rows',
    // [2026-12-29 02:30 AM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R2b — o2 row count from the list route (count=estimate, OB-L2 G2) and o5 one column per role (core.roles.effective)
    'col.rows.est': 'about {n} (planner estimate)', 'col.rows.capped': 'at least {n}', 'col.rows.none': 'no count from this list',
    'col.empty': 'No collection you may read', 'col.emptyHint': 'Add a defineEntity to a module, or ask for a read permission.',
    records: 'Records', schema: 'Schema', rules: 'Rules',
    'rec.noScreen': 'No screen for this collection.', 'rec.noScreenHow': 'Add defineScreen({ entity, views: [\'list\', \'form\', \'detail\'] }) to its module.',
    'sch.fields': 'Fields', 'sch.actions': 'Actions and routes', 'sch.h.field': 'Field', 'sch.h.kind': 'Kind', 'sch.h.req': 'Required', 'sch.h.limit': 'Limit', 'sch.h.search': 'Search',
    'sch.h.list': 'In list', 'sch.h.flags': 'Flags', 'sch.h.verb': 'Verb', 'sch.h.action': 'Action', 'sch.h.http': 'HTTP', 'sch.ext': 'Fields added by app {app}',
    'sch.readOnly': 'Schema is code: change the defineEntity and add a migration (bizcity migrate draft), then deploy. It is not edited here.',
    'sch.routesFrom': 'Routes come from /api/v1/openapi.json (only what you may call).', 'sch.notCallable': 'not callable by you',
    'rul.who': 'Who may do what', 'rul.h.action': 'Action', 'rul.h.needs': 'Needs', 'rul.h.you': 'You',
    'rul.isolation': 'Tenant isolation is always on: every row belongs to one tenant and the database refuses rows of another tenant.',
    'rul.roles': 'A column per role needs GET /api/v1/roles/effective (users:write). Not available to you here, so only the permission codes are shown.',
    'rul.rolesFrom': 'One column per role: GET /api/v1/roles/effective (permissions after implications and Deny rules). Read only; roles are changed elsewhere.', 'rul.denied': 'denied by {by}',
    'mod.title': 'Modules', 'mod.hint': 'Modules this instance runs (GET /api/v1/modules). Installing a module is a deployment step (bizcity module install, then ops install), not done from the browser.',
    'mod.h.module': 'Module', 'mod.h.source': 'Source', 'mod.h.code': 'Code version', 'mod.h.installed': 'Installed', 'mod.h.state': 'State', 'mod.h.tenant': 'For this tenant',
    // [2026-12-31 12:46 AM Johnny Chu - Chu Hoàng Anh] OB-L4 G1 — o6 Source / State from core.module.list (static vs packed, lock digest + date, degraded, not loaded with the fix)
    'mod.static': 'static', 'mod.packed': 'packed', 'mod.lock': 'lock {d}', 'mod.degraded': 'degraded', 'mod.notLoaded': 'not loaded',
    'mod.noSource': 'unknown', 'mod.noSourceHint': 'This server does not say where its modules come from (core 0.9.18 or older).',
    'mod.fixArtifact': 'Reinstall the pack: bizcity module install {f}. Never edit an installed pack.', 'mod.fixStatic': 'Install it with the module install step (node ops.mjs install), then restart the server.',
    'mod.notLoadedHint': 'Modules the server did not load at start. Each says why and how to fix it.',
    'mod.on': 'on', 'mod.off': 'off', 'mod.required': 'required', 'mod.disable': 'Disable…', 'mod.enable': 'Enable…', 'mod.reason': 'Reason (written to the audit log)',
    'mod.sheetDisable': 'Disable {m} for this tenant', 'mod.sheetEnable': 'Enable {m} for this tenant', 'mod.reasonShort': 'Write at least 3 characters.',
    'mod.healthy': 'healthy', 'mod.unhealthy': 'unhealthy',
    'lock.perm': 'Needs {p}.', 'lock.permHow': 'Ask an owner for this permission.', 'lock.required': 'Required module.', 'lock.requiredHow': 'Other modules need it: {by}.',
    'st.denied': 'You do not have permission to see this', 'st.deniedHint': 'Needs {p}. Ask an owner of the tenant.',
    'st.session': 'Session ended', 'st.sessionHint': 'You were signed out (password changed, account locked or session expired). Sign in again.',
    'st.retry': 'Retry', 'st.signIn': 'Sign in again',
    // [2026-12-31 02:14 AM Johnny Chu - Chu Hoàng Anh] OB-L4 ROLES — the step-up sheet the Roles screen opens when the core asks for the password
    'su.title': 'Confirm it is you', 'su.go': 'Continue',
    'na.title': 'Not on this instance', 'na.hint': 'This screen needs the {a} actions, which this server does not mount.',
    'api.title': 'API (OpenAPI)', 'api.hint': 'Every action you may call, read from /api/v1/openapi.json with your session.',
    // [2026-12-29 11:14 AM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 — p2 Jobs / p3 Events words (CONSOLE-OPS.md, approved 2026-12-29)
    // [2026-12-30 12:51 AM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 G4 — p1 Files (core.files.targets / core.files.list, upload, signed link, revoke)
    'nav.files': 'Files', 'fil.title': 'Files',
    'fil.hint': 'Files belong to a record. Upload goes to an upload target the app declared; the server checks the target\'s permission, size, type (by content) and the tenant quota. Source: GET /api/v1/files/targets and GET /api/v1/files.',
    'fil.absent': 'This server does not serve files. Turn them on with createServer({ files: { uploads: [ … ] } }).',
    'fil.quota': 'Used {u} of {q}', 'fil.target': 'Upload target', 'fil.record': 'Record id', 'fil.open': 'Show files', 'fil.badRecord': 'A record id is letters, digits, - _ . : (1–64).',
    'fil.noTargets': 'No upload target applies to you', 'fil.noTargetsHint': 'The app declares targets in createServer({ files: { uploads } }); each needs a permission of yours.',
    'fil.pick': 'Pick a target and a record', 'fil.pickHint': 'Files are listed per record: type the id of a record of that collection.',
    'fil.of': 'Files of {d}', 'fil.empty': 'No file on this record', 'fil.emptyHint': 'Upload one with Upload….', 'fil.truncated': 'Showing the newest 200.',
    'fil.h.file': 'File', 'fil.h.type': 'Type', 'fil.h.size': 'Size', 'fil.h.added': 'Added',
    'fil.upload': 'Upload…', 'fil.uploadSheet': 'Upload to {d}', 'fil.uploadHint': 'Up to {m}, types: {a}. The server decides the type from the content, not the name.',
    'fil.file': 'File', 'fil.send': 'Upload', 'fil.readOnly': 'Read only: uploading here needs {p}.',
    'fil.link': 'Get link…', 'fil.linkSheet': 'Signed link — {f}', 'fil.ttl': 'Valid for', 'fil.inline': 'Open in the browser (inline) when the type is safe',
    'fil.linkReady': 'Link ready · expires {t}', 'fil.copy': 'Copy', 'fil.linkHint': 'The link carries a signature, not your session. Anyone with it can download until it expires or is revoked.',
    'fil.get': 'Get link', 'fil.revoke': 'Revoke links…', 'fil.revokeSheet': 'Revoke every link of {f}?', 'fil.revokeBody': 'Every signed link handed out for this file stops working (410). New links can still be made.',
    'fil.err.FILE_TOO_LARGE': 'Too large for this target ({m} at most).', 'fil.err.FILE_TYPE_NOT_ALLOWED': 'This type is not accepted here (detected: {d}).',
    'fil.err.FILE_QUOTA_EXCEEDED': 'The tenant quota is used up ({u} of {q}). Remove files or ask for a bigger quota.',
    'fil.s30': '30 seconds', 'fil.s300': '5 minutes', 'fil.s900': '15 minutes',
    'nav.operate': 'Operate', 'nav.jobs': 'Jobs', 'nav.events': 'Events',
    'job.title': 'Jobs', 'job.hint': 'Background jobs and schedules this app defines, and how their runs are doing in this tenant. Source: GET /api/v1/jobs (core.jobs.list).',
    'job.h.job': 'Job', 'job.h.kind': 'Kind', 'job.h.every': 'Runs', 'job.h.pending': 'Waiting', 'job.h.retry': 'Retrying', 'job.h.dead': 'Dead', 'job.h.last': 'Last done', 'job.h.error': 'Last error',
    'job.schedule': 'schedule', 'job.job': 'on request', 'job.empty': 'No job or schedule', 'job.emptyHint': 'Define one with defineSchedule or defineJob and register it with registerJobs.',
    'job.run': 'Run now…', 'job.runSheet': 'Run {j} now for this tenant', 'job.runBody': 'Queues one run of this schedule now (event {j}.run-requested). It runs when the event runtime picks it up, and the run is written to evidence.',
    'job.byEnqueue': 'Queued by the app (enqueue), not from here.',
    // [2026-12-30 01:45 AM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 cancel — p2: cancel one waiting run (core.jobs.cancel) behind the same confirmation
    'job.cancel': 'Cancel a run…', 'job.cancelSheet': 'Cancel one waiting run of {j}', 'job.cancelDo': 'Cancel run', 'job.cancelThis': 'Cancel this run…',
    'job.cancelBody': 'Cancels one run that has not started yet (waiting, no attempt). A run that started, finished or is retrying cannot be cancelled. The cancel is written to evidence.',
    'job.byEvent': 'Event id', 'job.bySlot': 'Cron slot (local time of the schedule)', 'job.whichHint': 'Fill in one: the event id shown after Run now, or the cron slot as YYYY-MM-DDTHH:MM.',
    'job.badEvent': 'Event id must be a UUID.', 'job.badSlot': 'Cron slot must look like 2026-12-30T07:00.', 'job.oneOf': 'Fill in the event id or the cron slot, not both.',
    'job.ran': 'Run of {j} queued (event {e}).', 'job.cancelled': 'Cancelled run {e} of {j}.',
    'job.err.notFound': 'No such run of this job in this tenant. A cron slot exists only once it is due: check the slot (local time of the schedule) or the event id.',
    'job.err.notPending': 'This run is no longer waiting ({s}, {n} attempts). Only a run that has not started can be cancelled.',
    'every.hourly': 'hourly', 'every.daily': 'daily', 'every.dailyAt': 'daily at {h}', 'every.weekly': 'weekly, day {d}', 'every.monthly': 'monthly, day {d}', 'every.cron': 'cron {c}',
    'evt.title': 'Events', 'evt.hint': 'Who listens to which domain events, and the deliveries waiting, done and dead per receiver in this tenant. Source: GET /api/v1/system/events (core.events.status).',
    'evt.h.consumer': 'Receiver', 'evt.h.on': 'Listens to', 'evt.h.pending': 'Waiting', 'evt.h.done': 'Done', 'evt.h.dead': 'Dead', 'evt.h.oldest': 'Oldest waiting',
    'evt.gone': 'not registered in this process', 'evt.empty': 'No receiver and no delivery', 'evt.emptyHint': 'Register a subscriber with defineSubscriber + registerSubscribers.',
    'evt.replay': 'Replay…', 'evt.replaySheet': 'Replay events for {c}', 'evt.replayBody': 'Clears the processed marks of {c} for events in the window and delivers them again. The receiver must accept a second delivery. Written to evidence.',
    'evt.from': 'From', 'evt.to': 'To (optional)', 'evt.type': 'Event type (optional)', 'evt.subject': 'Subject (optional)', 'evt.replayed': '{n} deliveries reset.',
    'evt.needFrom': 'From is required.', 'evt.badTime': 'Not a date and time.', 'evt.toAfter': 'To must be after From.',
    // [2026-12-30 06:44 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 G5 — p3b Dead tab
    'evt.tab.receivers': 'Receivers', 'evt.tab.dead': 'Dead',
    'dead.hint': 'Deliveries that ran out of attempts, newest event first, 50 per page. No event payload. Source: GET /api/v1/system/events/dead (core.events.dead).',
    'dead.h.at': 'Died', 'dead.h.consumer': 'Receiver', 'dead.h.type': 'Event', 'dead.h.subject': 'Subject', 'dead.h.attempts': 'Attempts', 'dead.h.error': 'Last error',
    'dead.unknownAt': 'before this was recorded', 'dead.filter': 'Receiver: {c}', 'dead.all': 'All receivers', 'dead.more': 'Load 50 more', 'dead.end': 'End of the list.',
    'dead.empty': 'No dead delivery', 'dead.emptyHint': 'Every delivery in this tenant was handled or is still being tried.', 'dead.emptyOne': 'No dead delivery for {c}',
    'dead.details': 'Details', 'dead.sheet': 'Dead delivery', 'dead.event': 'Event id', 'dead.noPayload': 'The event payload is not shown here.',
    'dead.replay': 'Replay this receiver…', 'dead.open': 'Show the {n} dead deliveries of {c}', 'close': 'Close',
    // [2026-12-30 07:02 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 G6 — p3c Recent tab
// [2026-12-30 07:09 PM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-09 m1–m5 — collection draft (docs/ui/CONSOLE-COLLECTION-DRAFT.md, owner approved 2026-12-30)
    // [2026-12-30 07:35 PM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-09 m1–m5 — mig.hint names the route /api/v1/migrations/plan (moved out of /console/ by #1252)
    'nav.migrations': 'Migrations', 'mig.title': 'Migrations', 'mig.hint': 'Pending migration files and waiting drafts, with the verdict apply would act on. Same scan as bizcity migrate plan. Source: GET /api/v1/migrations/plan (core.migrations.plan).',
    'mig.new': 'New collection…', 'mig.apply': 'Apply…', 'mig.change': 'Change fields…',
    'mig.h.file': 'File', 'mig.h.verdict': 'Verdict', 'mig.h.statements': 'Statement', 'mig.h.todo': 'What to do',
    'mig.v.pending': 'pending', 'mig.v.refused': 'refused', 'mig.v.reviewed': 'reviewed', 'mig.v.legacy': 'legacy',
    'mig.todo.pending': 'Nothing: it will run.', 'mig.todo.refused': 'Drops data. Back up, add -- bizcity:destructive-reviewed <reason> in the file, or remove the file. Apply is locked until then.',
    'mig.todo.reviewed': 'Reviewed: {r}', 'mig.todo.legacy': 'Older file, runs as before.', 'mig.waiting': 'Waiting drafts', 'mig.waitingHint': 'A .sql.draft is not applied until it is promoted by Apply (dev) or renamed by hand.',
    'mig.empty': 'Nothing to change', 'mig.emptyHint': 'No pending migration and no waiting draft: the database matches the migration files.',
    'mig.blocked': 'Apply locked: {n} refused file(s)', 'mig.prod': 'Production: Define and Plan work; apply runs from the deploy job with the migration role:', 'mig.writeLock': 'Needs devtools:write.',
    'mig.sheet': 'New collection · draft', 'mig.sheetEdit': 'Change {k} · draft', 'mig.step1': '① Define', 'mig.step2': '② Plan', 'mig.step3': '③ Apply',
    'mig.defineHint': 'Nothing is written in this step: the server builds the declaration and a migration draft against the live schema (read-only).',
    'mig.key': 'Key (module.name)', 'mig.label': 'Label', 'mig.table': 'Table (from the key)', 'mig.archive': 'Archive instead of delete (can be restored)',
    'mig.fields': 'Fields', 'mig.f.name': 'Name', 'mig.f.kind': 'Type', 'mig.f.label': 'Label', 'mig.f.required': 'Required', 'mig.f.search': 'Search', 'mig.f.default': 'Default',
    'mig.f.values': 'Values (comma)', 'mig.f.to': 'Refers to (module.name)', 'mig.f.remove': 'Remove field {n}', 'mig.addField': '+ Add field', 'mig.system': 'id, tenant_id, created_by, created_at, updated_at, archived_at are added for you.',
    'mig.read': 'Read permission', 'mig.write': 'Write permission (empty = read only)', 'mig.code': 'Declaration (code)', 'mig.codeHint': 'Preview; the server returns the exact text with the draft.',
    'mig.build': 'Build draft →', 'mig.back': '← Back', 'mig.next': 'Continue to apply →', 'mig.applyN': 'Apply {n}',
    'mig.e.key': 'Use module.name: lowercase letters, digits, dash.', 'mig.e.label': 'Required.', 'mig.e.name': 'Lowercase letters, digits and _, starting with a letter.', 'mig.e.reserved': '{n} is a system column.',
    'mig.e.dup': 'Field {n} appears twice.', 'mig.e.values': 'An enum needs values.', 'mig.e.to': 'A ref needs module.name.', 'mig.e.default': 'Not a number.', 'mig.e.perm': 'Use area:verb, e.g. documents:read.',
    'mig.e.fields': 'Add at least one field.', 'mig.e.archiveWrite': 'Archive needs a write permission.',
    'mig.noChange': 'Nothing to change: the model and the database already match.', 'mig.refusals': 'Refused by the draft', 'mig.refusalsLock': 'The draft refuses {n} change(s): removing or renaming a field is done by hand. Apply is locked.',
    'mig.sql': 'Draft SQL', 'mig.sqlHint': 'Read-only preview. Copy or download it; edits to SQL happen in the file.', 'mig.copy': 'Copy', 'mig.copied': 'Copied.', 'mig.download': 'Download .sql.draft',
    'mig.notes': 'Notes', 'mig.statements': '{n} statement(s)',
    'mig.confirmHint': 'Writes the draft file, promotes it and applies every pending migration. Schema changes are not undone by this screen.',
    'mig.typeTable': 'Type the table name to confirm: {t}', 'mig.typeApply': 'Type apply to confirm', 'mig.password': 'Your password (the server asks again for a high-risk change)', 'mig.wrongPassword': 'Wrong password.',
    'mig.applied': 'Applied: {f}.', 'mig.appliedNone': 'Applied: nothing was pending.', 'mig.restart': 'Restart the app with {f} in its entities list: the collection then answers over REST, MCP and the SDK.', 'mig.copyCode': 'Put this declaration in the app (no collections folder is set on this server):',
    'mig.stale': 'The plan changed since you saw it (a file was added, removed or edited). Nothing was applied.', 'mig.backToPlan': 'Back to plan',
    'mig.refused': 'Stopped: {f} drops data and has no review marker. Nothing was applied.', 'mig.pendingFirst': 'Apply the pending migrations first ({f}); a draft would repeat them.',
    'mig.draftWaiting': 'A draft is already waiting: apply it or delete it, then draft again.', 'mig.devOnly': 'Only in the dev profile. Here: {r}',
    'evt.tab.recent': 'Recent', 'recent.hint': 'The newest domain events of this tenant, newest first, 50 per page. Metadata only, never the payload. Source: GET /api/v1/system/events/recent (core.events.recent).',
    'recent.h.at': 'When', 'recent.h.type': 'Type', 'recent.h.subject': 'Subject', 'recent.h.source': 'From module', 'recent.h.actor': 'By', 'recent.h.deliveries': 'Deliveries',
    'recent.pending': 'waiting {n}', 'recent.done': 'done {n}', 'recent.dead': 'dead {n}', 'recent.skipped': 'skipped {n}', 'recent.none': 'no receiver',
    'recent.filter': 'Type: {t}', 'recent.all': 'All types', 'recent.byType': 'Only {t}',
    'recent.empty': 'No domain event yet', 'recent.emptyHint': 'Events appear here when a module emits one (emitEvent).', 'recent.emptyOne': 'No event of type {t}',
    'recent.live': 'Refreshing every 5 s', 'recent.paused': 'Paused', 'recent.hidden': 'Paused while the tab is hidden', 'recent.failed': 'Stopped after an error',
    'recent.pause': 'Pause', 'recent.resume': 'Resume', 'recent.updated': 'Updated {t}',
    // [2026-12-29 12:13 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 — p3 Live chip
    // [2026-12-29 03:17 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 — p5 · p6 API Playground
    'nav.playground': 'API Playground', 'pg.title': 'API Playground', 'pg.find': 'Find an operation',
    'pg.hint': 'Calls run with your signed-in session; your token is never shown and there is no key field. Only operations in your own OpenAPI document are listed (GET /api/v1/openapi.json).',
    'pg.count': '{n} of {m} operations in your OpenAPI document', 'pg.empty': 'No operation matches', 'pg.emptyHint': 'Clear the search.', 'pg.none': 'Your OpenAPI document lists no operation.',
    'pg.pick': 'Pick an operation from the list.', 'pg.read': 'read', 'pg.write': 'write', 'pg.perm': 'Permission {p}', 'pg.permYou': 'you have it', 'pg.public': 'public',
    'pg.params': 'Parameters', 'pg.body': 'Body from the request schema', 'pg.optional': 'Optional fields: {f}', 'pg.auth': 'Authorization: Bearer · your session (not shown)',
    'pg.send': 'Send', 'pg.sendWrite': 'Send…', 'pg.curl': 'Copy as curl', 'pg.curlHint': 'curl uses $TOKEN, never your token.', 'pg.copied': 'Copied.',
    'pg.response': 'Response', 'pg.status': '{s} · {ms} ms · request {id}', 'pg.truncated': '… (cut at {n} characters)',
    'pg.need': '{f} is required.', 'pg.badJson': 'The body is not valid JSON: {m}', 'pg.bodyObj': 'The body must be a JSON object.',
    'pg.confirmTitle': 'Send a write: {a}', 'pg.c.request': 'Request', 'pg.c.action': 'Action', 'pg.c.tenant': 'Tenant', 'pg.c.as': 'As', 'pg.c.key': 'Idempotency-Key', 'pg.c.keyNew': 'new for this send',
    'pg.c.warn': 'Not a sandbox: this changes real data on this instance. The server checks your permission again.', 'pg.sendNow': 'Send write',
    // [2026-12-29 03:27 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 — p4 Logs
    'nav.logs': 'Logs', 'log.title': 'Logs', 'log.requests': 'Requests', 'log.evidence': 'Evidence',
    'log.hint': 'Recent requests the inspector captured (core.inspect.traces, devtools:read): the same data as the inspector bar. In production (sampled) no SQL text is kept, only fingerprint, table and time. Server logs stay on the server (stdout / LOG_DIR).',
    'log.h.when': 'When', 'log.h.request': 'Request', 'log.h.result': 'Result', 'log.h.time': 'Time', 'log.h.sql': 'SQL',
    'log.ok': 'ok', 'log.error': '{n} error', 'log.rejected': '{n} refused', 'log.empty': 'No request captured yet', 'log.emptyHint': 'Use the app, then reload. In sampled mode only the sampled share is kept.',
    'log.off': 'The inspector is off on this server', 'log.offHint': 'Set INSPECTOR=sampled (production) or INSPECTOR=dev (development machine) and restart.',
    'log.mode.dev': 'Inspector mode: dev · every request captured', 'log.mode.sampled': 'Inspector mode: sampled · not capturing', 'log.mode.on': 'Inspector mode: sampled · capturing {r} % until {t}',
    'log.sample': 'Sample 5 % for 15 min', 'log.stop': 'Stop sampling', 'log.sampleSheet': 'Sample 5 % of requests for 15 minutes',
    'log.sampleBody': 'The inspector keeps 5 % of requests for 15 minutes, in memory only, without SQL text or customer data. The flag is written to the audit log.',
    'log.stopSheet': 'Stop sampling now', 'log.stopBody': 'The inspector stops keeping new requests. What it already kept stays until it expires.',
    'log.sampleDev': 'Sampling is for INSPECTOR=sampled (production). This server runs the inspector in dev mode: every request is already captured.',
    'log.sampleHow': 'Mount inspectSampleAction (@bizcity/platform/inspect/actions) in createServer({ actions }); createServer mounts only the read actions.',
    'log.trace': 'Trace {t}', 'log.close': 'Close', 'log.status': 'Status', 'log.action': 'Action', 'log.spans': 'Spans', 'log.events': 'Events', 'log.audit': 'Evidence',
    'log.none': '—', 'log.pack': 'Download trace pack', 'log.packHint': 'core.inspect.pack: one JSON file to reproduce the request, without customer data.',
    'log.inBar': 'Open in the inspector bar', 'log.gone': 'This request is no longer kept (older than the inspector keeps, or another tenant).',
    // [2026-12-30 08:26 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 G7 — p4b evidence list (core.evidence.list)
    'ev.find': 'Evidence id', 'ev.open': 'Open', 'ev.hint': 'Look up one record by id: GET /api/v1/evidence/:id (core.evidence.get, hash checked).',
    'evl.hint': 'Evidence records, newest first: GET /api/v1/evidence (core.evidence.list, devtools:read). The list leaves out the changes; open a row to see them with the hash check (core.evidence.get). Server logs and the run log stay off the API.',
    'evl.action': 'Action', 'evl.actor': 'Who', 'evl.ok': 'Result', 'evl.from': 'From', 'evl.to': 'To', 'evl.any': 'any', 'evl.okTrue': 'ok', 'evl.okFalse': 'refused',
    'evl.apply': 'Apply', 'evl.clear': 'Clear filters', 'evl.fromTo': '"From" must be before "To".', 'evl.actorHint': 'kind:id, e.g. user:4',
    'evl.h.seq': '#', 'evl.h.at': 'When', 'evl.h.actor': 'Who', 'evl.h.action': 'Action', 'evl.h.object': 'Object', 'evl.h.result': 'Result',
    'evl.open': 'Open', 'evl.more': 'Load 50 more', 'evl.end': 'No more records.', 'evl.empty': 'No evidence yet', 'evl.emptyOne': 'No evidence matches these filters',
    'evl.emptyHint': 'Each write the server accepts or refuses is recorded here with who did it.', 'evl.listDenied': 'The list needs devtools:read; open by id still works.',
    'ev.badId': 'An evidence id is a whole number.', 'ev.h.at': 'At', 'ev.h.actor': 'Who', 'ev.h.action': 'Action', 'ev.h.object': 'Object', 'ev.h.request': 'Request', 'ev.h.result': 'Result', 'ev.h.chain': 'Chain', 'ev.h.changes': 'Changes',
    'ev.valid': 'hash checked · linked', 'ev.broken': 'hash does not match', 'ev.unlinked': 'hash ok · not linked to the row before', 'ev.legacy': 'before the hash chain',
    'live.on': 'Live', 'live.new': 'Live · {n} new', 'live.connecting': 'Connecting…', 'live.reconnecting': 'Reconnecting…', 'live.off': 'Live off',
    'live.hint': 'Your own notifications, as they arrive (GET /api/v1/notifications/stream). Domain events have no live stream yet (G6).',
    'live.absent': 'This server does not mount the notification stream. Mount it with mountNotificationStreamRoutes(app) in createServer({ extend }).',
    'live.session': 'The stream closed: your session ended. Sign in again.', 'live.denied': 'The stream needs a signed-in person (not an API key).',
    'live.last': 'Last: {t}', 'live.retry': 'Trying again in {s} s.', 'live.reset': 'Some notifications were older than the stream keeps; the counts were reloaded.',
    'ops.confirm': 'I understand this changes data', 'ops.mountHow': 'Mount {set} in createServer({ actions }).', 'ops.notMounted': 'Not mounted on this server.',
    // [2026-12-29 11:07 AM Johnny Chu - Chu Hoàng Anh] OB-L1 OB03-R3 — words of the rules editor (r1…r5)
    'rr.src': 'declared with access (OB03-R2)', 'rr.iso': 'Tenant isolation', 'rr.isoOn': 'always on', 'rr.edit': 'Edit rules…', 'rr.editing': 'Editing',
    'rr.legend': '✓ granted · — not granted (deny by default) · ✗ removed by a deny rule. Source: GET /api/v1/roles/matrix.',
    'rr.op.delete': 'delete = archive', 'rr.na': 'not generated',
    'rr.place': 'Where each role holds', 'rr.placeHint': 'A person given a role at one branch lists and opens only rows of that branch; given it for the whole tenant, all rows. Assignments are edited on Users, not here.',
    'rr.cond': 'Conditions on a rule', 'rr.condBadge': 'read only', 'rr.condHint': '"Only rows I created" and "documents of the last N days" are understood by the server, in lists and on each row. Stored conditions wait for a later release; they are not edited here.',
    'rr.noAccess': 'No rules to edit here', 'rr.noAccessHint': 'This collection is declared with read / write permissions, not per operation. Its rule is {r} / {w}; edit them on Roles.',
    'rr.noCustom': 'No custom roles yet', 'rr.noCustomHint': 'Only system roles exist; they are defined in code and locked. Create a role on Roles, then give it permissions here.',
    'rr.readOnly': 'Read only for you', 'rr.pick': 'Role to change', 'rr.unsaved': '{n} changes not saved',
    'rr.lockNote': 'System roles are defined in code and locked here. A click only marks a cell; nothing is saved until you confirm.',
    'rr.sheet': 'Change {r}', 'rr.stepChoose': '① Choose', 'rr.stepConfirm': '② Confirm', 'rr.grant': 'Grant {p}', 'rr.revoke': 'Remove grant {p}',
    'rr.reason': 'Why * (3–500 characters, kept in the role history)', 'rr.reasonShort': 'Write why, 3 to 500 characters.', 'rr.nothing': 'Mark at least one cell.',
    'rr.via': 'Saved through core.roles.update (PATCH /api/v1/roles/{r}, version {v}). Needs users:write. No other write path.',
    'rr.review': 'Review {n} changes →', 'rr.confirm': 'Confirm changes to {r}', 'rr.before': 'Before', 'rr.after': 'After',
    'rr.people': '{n} people hold this role. After saving, the change applies from each person\'s next request.', 'rr.archive': 'Archive is not a hard delete; archived rows can be restored.',
    'rr.back': '← Back', 'rr.save': 'Save {n} changes',
    'rr.password': 'Your password', 'rr.passwordHint': 'This change opens a high-risk permission. Re-enter your password (valid 10 minutes), then save again.', 'rr.wrongPw': 'Wrong password. Try again.',
    'rr.saved': 'Saved: {r} is now version {v}.', 'rr.stale': 'Someone else changed this role', 'rr.staleHint': 'Nothing was saved. Reload the role, check their change, and mark yours again.', 'rr.reload': 'Reload role',
    'rr.forbidden': 'Not allowed', 'rr.forbiddenHint': 'The server refused: your role lacks this permission, or a rule exceeds what you may grant.',
    'rr.lock.na': 'This operation is not generated for the collection.', 'rr.lock.system': 'System role, defined in code: not editable here.',
    'rr.lock.deny': 'Removed by deny rule {by}: deny rules are edited on Roles.', 'rr.lock.base': 'Comes from the base role: change it on Roles.',
    'rr.lock.implied': 'Granted through another permission, not a rule of its own.', 'rr.lock.restriction': 'Restriction role: only deny rules.',
    yes: 'yes', no: 'no', cancel: 'Cancel',
  },
  vi: {
    title: 'Bảng điều khiển Open Backend', tenant: 'đơn vị {t}', signOut: 'Đăng xuất', lang: 'English',
    'nav.data': 'Dữ liệu', 'nav.access': 'Truy cập', 'nav.instance': 'Bản cài',
    'nav.collections': 'Bộ sưu tập', 'nav.modules': 'Phân hệ', 'nav.users': 'Người dùng', 'nav.roles': 'Vai', 'nav.rules': 'Luật', 'nav.settings': 'Cài đặt', 'nav.api': 'API (OpenAPI)',
    'col.title': 'Bộ sưu tập', 'col.find': 'Tìm bộ sưu tập',
    'col.hint': 'Mọi bộ sưu tập module khai bằng defineEntity mà bạn được đọc. Nguồn: GET /api/v1/meta/entities (lọc theo quyền đọc; module đã tắt không hiện).',
    'col.h.collection': 'Bộ sưu tập', 'col.h.module': 'Module', 'col.h.fields': 'Trường', 'col.h.lifecycle': 'Vòng đời', 'col.h.perm': 'Quyền đọc / ghi', 'col.h.http': 'HTTP', 'col.h.open': 'Mở', 'col.h.rows': 'Số dòng',
    'col.rows.est': 'khoảng {n} (ước lượng của CSDL)', 'col.rows.capped': 'ít nhất {n}', 'col.rows.none': 'list này không trả số dòng',
    'col.empty': 'Không có bộ sưu tập bạn được đọc', 'col.emptyHint': 'Thêm defineEntity vào một module, hoặc xin quyền đọc.',
    records: 'Bản ghi', schema: 'Lược đồ', rules: 'Luật',
    'rec.noScreen': 'Bộ sưu tập này chưa có màn.', 'rec.noScreenHow': 'Thêm defineScreen({ entity, views: [\'list\', \'form\', \'detail\'] }) vào module của nó.',
    'sch.fields': 'Trường', 'sch.actions': 'Action và route', 'sch.h.field': 'Trường', 'sch.h.kind': 'Kiểu', 'sch.h.req': 'Bắt buộc', 'sch.h.limit': 'Giới hạn', 'sch.h.search': 'Tìm',
    'sch.h.list': 'Trong danh sách', 'sch.h.flags': 'Cờ', 'sch.h.verb': 'Động từ', 'sch.h.action': 'Action', 'sch.h.http': 'HTTP', 'sch.ext': 'Trường app {app} thêm',
    'sch.readOnly': 'Lược đồ là mã: sửa defineEntity và thêm migration (bizcity migrate draft), rồi triển khai. Không sửa ở đây.',
    'sch.routesFrom': 'Route lấy từ /api/v1/openapi.json (chỉ những gì bạn được gọi).', 'sch.notCallable': 'bạn không gọi được',
    'rul.who': 'Ai được làm gì', 'rul.h.action': 'Action', 'rul.h.needs': 'Cần quyền', 'rul.h.you': 'Bạn',
    'rul.isolation': 'Cách ly đơn vị luôn bật: mỗi dòng thuộc một đơn vị và CSDL từ chối dòng của đơn vị khác.',
    'rul.roles': 'Cột theo từng vai cần GET /api/v1/roles/effective (users:write). Bạn không dùng được ở đây nên chỉ hiện mã quyền.',
    'rul.rolesFrom': 'Mỗi vai một cột: GET /api/v1/roles/effective (quyền sau khi kéo theo và trừ luật Cấm). Chỉ đọc; đổi vai ở chỗ khác.', 'rul.denied': 'bị chặn bởi {by}',
    'mod.title': 'Phân hệ', 'mod.hint': 'Phân hệ bản cài này chạy (GET /api/v1/modules). Cài module là bước triển khai (bizcity module install, rồi ops install), không làm từ trình duyệt.',
    'mod.h.module': 'Phân hệ', 'mod.h.source': 'Nguồn', 'mod.h.code': 'Bản mã', 'mod.h.installed': 'Đã cài', 'mod.h.state': 'Trạng thái', 'mod.h.tenant': 'Ở đơn vị này',
    'mod.static': 'tĩnh', 'mod.packed': 'đóng gói', 'mod.lock': 'lock {d}', 'mod.degraded': 'suy giảm', 'mod.notLoaded': 'không nạp',
    'mod.noSource': 'không rõ', 'mod.noSourceHint': 'Máy chủ này không cho biết module đến từ đâu (lõi 0.9.18 trở về trước).',
    'mod.fixArtifact': 'Cài lại gói: bizcity module install {f}. Không sửa gói đã cài.', 'mod.fixStatic': 'Cài module bằng bước cài module (node ops.mjs install), rồi khởi động lại máy chủ.',
    'mod.notLoadedHint': 'Module máy chủ không nạp lúc khởi động. Mỗi dòng nói lý do và cách sửa.',
    'mod.on': 'bật', 'mod.off': 'tắt', 'mod.required': 'bắt buộc', 'mod.disable': 'Tắt…', 'mod.enable': 'Bật…', 'mod.reason': 'Lý do (ghi vào nhật ký)',
    'mod.sheetDisable': 'Tắt {m} ở đơn vị này', 'mod.sheetEnable': 'Bật {m} ở đơn vị này', 'mod.reasonShort': 'Viết ít nhất 3 ký tự.',
    'mod.healthy': 'khoẻ', 'mod.unhealthy': 'không khoẻ',
    'lock.perm': 'Cần quyền {p}.', 'lock.permHow': 'Xin chủ đơn vị cấp quyền này.', 'lock.required': 'Phân hệ bắt buộc.', 'lock.requiredHow': 'Phân hệ khác cần nó: {by}.',
    'st.denied': 'Bạn không có quyền xem mục này', 'st.deniedHint': 'Cần quyền {p}. Hỏi chủ đơn vị.',
    'st.session': 'Phiên đã hết', 'st.sessionHint': 'Bạn đã bị đăng xuất (đổi mật khẩu, khoá tài khoản hoặc phiên hết hạn). Đăng nhập lại.',
    'st.retry': 'Thử lại', 'st.signIn': 'Đăng nhập lại',
    // [2026-12-31 02:14 AM Johnny Chu - Chu Hoàng Anh] OB-L4 ROLES
    'su.title': 'Xác nhận là bạn', 'su.go': 'Tiếp tục',
    'na.title': 'Bản cài này không có', 'na.hint': 'Màn này cần các action {a}, máy chủ này không gắn.',
    'api.title': 'API (OpenAPI)', 'api.hint': 'Mọi action bạn được gọi, đọc từ /api/v1/openapi.json bằng phiên của bạn.',
    // [2026-12-30 12:51 AM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 G4 — p1 Tệp
    'nav.files': 'Tệp', 'fil.title': 'Tệp',
    'fil.hint': 'Tệp thuộc về một bản ghi. Tải lên đi vào một đích tải lên app đã khai; máy chủ kiểm quyền của đích, cỡ, kiểu (theo nội dung) và hạn mức đơn vị. Nguồn: GET /api/v1/files/targets và GET /api/v1/files.',
    'fil.absent': 'Máy chủ này không phục vụ tệp. Bật bằng createServer({ files: { uploads: [ … ] } }).',
    'fil.quota': 'Đã dùng {u} trên {q}', 'fil.target': 'Đích tải lên', 'fil.record': 'Mã bản ghi', 'fil.open': 'Xem tệp', 'fil.badRecord': 'Mã bản ghi gồm chữ, số, - _ . : (1–64 ký tự).',
    'fil.noTargets': 'Không có đích tải lên nào dùng được với bạn', 'fil.noTargetsHint': 'App khai đích trong createServer({ files: { uploads } }); mỗi đích cần một quyền bạn có.',
    'fil.pick': 'Chọn một đích và một bản ghi', 'fil.pickHint': 'Tệp liệt kê theo bản ghi: gõ mã một bản ghi của bộ sưu tập đó.',
    'fil.of': 'Tệp của {d}', 'fil.empty': 'Bản ghi này chưa có tệp', 'fil.emptyHint': 'Tải lên bằng Tải lên….', 'fil.truncated': 'Đang hiện 200 tệp mới nhất.',
    'fil.h.file': 'Tệp', 'fil.h.type': 'Kiểu', 'fil.h.size': 'Cỡ', 'fil.h.added': 'Thêm lúc',
    'fil.upload': 'Tải lên…', 'fil.uploadSheet': 'Tải lên {d}', 'fil.uploadHint': 'Tối đa {m}, kiểu: {a}. Máy chủ xét kiểu theo nội dung, không theo tên.',
    'fil.file': 'Tệp', 'fil.send': 'Tải lên', 'fil.readOnly': 'Chỉ xem: tải lên ở đây cần {p}.',
    'fil.link': 'Lấy đường dẫn…', 'fil.linkSheet': 'Đường dẫn ký — {f}', 'fil.ttl': 'Hiệu lực', 'fil.inline': 'Mở trong trình duyệt (inline) khi kiểu an toàn',
    'fil.linkReady': 'Đã có đường dẫn · hết hạn {t}', 'fil.copy': 'Chép', 'fil.linkHint': 'Đường dẫn mang chữ ký, không mang phiên của bạn. Ai có nó đều tải được cho tới khi hết hạn hoặc bị thu hồi.',
    'fil.get': 'Lấy đường dẫn', 'fil.revoke': 'Thu hồi đường dẫn…', 'fil.revokeSheet': 'Thu hồi mọi đường dẫn của {f}?', 'fil.revokeBody': 'Mọi đường dẫn ký đã cấp cho tệp này ngừng dùng được (410). Vẫn cấp được đường dẫn mới.',
    'fil.err.FILE_TOO_LARGE': 'Quá cỡ của đích này (tối đa {m}).', 'fil.err.FILE_TYPE_NOT_ALLOWED': 'Đích này không nhận kiểu tệp này (nhận ra: {d}).',
    'fil.err.FILE_QUOTA_EXCEEDED': 'Đơn vị đã dùng hết hạn mức ({u} trên {q}). Gỡ bớt tệp hoặc xin nâng hạn mức.',
    'fil.s30': '30 giây', 'fil.s300': '5 phút', 'fil.s900': '15 phút',
    'nav.operate': 'Vận hành', 'nav.jobs': 'Việc nền', 'nav.events': 'Sự kiện',
    'job.title': 'Việc nền', 'job.hint': 'Việc nền và lịch app khai, cùng tình trạng các lượt chạy ở đơn vị này. Nguồn: GET /api/v1/jobs (core.jobs.list).',
    'job.h.job': 'Việc', 'job.h.kind': 'Loại', 'job.h.every': 'Nhịp', 'job.h.pending': 'Chờ', 'job.h.retry': 'Đang thử lại', 'job.h.dead': 'Hết lượt', 'job.h.last': 'Xong lần cuối', 'job.h.error': 'Lỗi cuối',
    'job.schedule': 'lịch', 'job.job': 'theo yêu cầu', 'job.empty': 'Chưa có việc hay lịch nào', 'job.emptyHint': 'Khai bằng defineSchedule hoặc defineJob rồi đăng ký bằng registerJobs.',
    'job.run': 'Chạy ngay…', 'job.runSheet': 'Chạy {j} ngay cho đơn vị này', 'job.runBody': 'Xếp một lượt chạy lịch này ngay (sự kiện {j}.run-requested). Lượt chạy khi runtime sự kiện nhận, và được ghi bằng chứng.',
    'job.byEnqueue': 'App xếp việc (enqueue), không chạy từ đây.',
    // [2026-12-30 01:45 AM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 cancel — p2: huỷ một lượt chờ
    'job.cancel': 'Huỷ một lượt…', 'job.cancelSheet': 'Huỷ một lượt chờ của {j}', 'job.cancelDo': 'Huỷ lượt', 'job.cancelThis': 'Huỷ lượt này…',
    'job.cancelBody': 'Huỷ một lượt chưa chạy (đang chờ, chưa thử lần nào). Lượt đã bắt đầu, đã xong hoặc đang thử lại thì không huỷ được. Việc huỷ được ghi bằng chứng.',
    'job.byEvent': 'Mã sự kiện', 'job.bySlot': 'Lượt cron (giờ địa phương của lịch)', 'job.whichHint': 'Điền một trong hai: mã sự kiện hiện sau Chạy ngay, hoặc lượt cron dạng YYYY-MM-DDTHH:MM.',
    'job.badEvent': 'Mã sự kiện phải là UUID.', 'job.badSlot': 'Lượt cron phải có dạng 2026-12-30T07:00.', 'job.oneOf': 'Điền mã sự kiện hoặc lượt cron, không điền cả hai.',
    'job.ran': 'Đã xếp một lượt {j} (sự kiện {e}).', 'job.cancelled': 'Đã huỷ lượt {e} của {j}.',
    'job.err.notFound': 'Không có lượt này của việc trong đơn vị. Lượt cron chỉ có khi đã đến hạn: kiểm tra lượt (giờ địa phương của lịch) hoặc mã sự kiện.',
    'job.err.notPending': 'Lượt này không còn chờ ({s}, {n} lần thử). Chỉ huỷ được lượt chưa chạy.',
    'every.hourly': 'hằng giờ', 'every.daily': 'hằng ngày', 'every.dailyAt': 'hằng ngày lúc {h}', 'every.weekly': 'hằng tuần, thứ {d}', 'every.monthly': 'hằng tháng, ngày {d}', 'every.cron': 'cron {c}',
    'evt.title': 'Sự kiện', 'evt.hint': 'Ai nghe sự kiện miền nào, và số lượt giao chờ / xong / hết lượt theo nơi nhận ở đơn vị này. Nguồn: GET /api/v1/system/events (core.events.status).',
    'evt.h.consumer': 'Nơi nhận', 'evt.h.on': 'Nghe', 'evt.h.pending': 'Chờ', 'evt.h.done': 'Xong', 'evt.h.dead': 'Hết lượt', 'evt.h.oldest': 'Chờ lâu nhất',
    'evt.gone': 'không đăng ký trong tiến trình này', 'evt.empty': 'Chưa có nơi nhận và lượt giao nào', 'evt.emptyHint': 'Đăng ký subscriber bằng defineSubscriber + registerSubscribers.',
    'evt.replay': 'Phát lại…', 'evt.replaySheet': 'Phát lại sự kiện cho {c}', 'evt.replayBody': 'Xoá dấu đã xử lý của {c} cho sự kiện trong khoảng và giao lại. Nơi nhận phải chịu được giao lại. Ghi bằng chứng.',
    'evt.from': 'Từ', 'evt.to': 'Đến (tuỳ chọn)', 'evt.type': 'Loại sự kiện (tuỳ chọn)', 'evt.subject': 'Chủ thể (tuỳ chọn)', 'evt.replayed': 'Đã đặt lại {n} lượt giao.',
    'evt.needFrom': 'Cần thời điểm Từ.', 'evt.badTime': 'Không phải ngày giờ.', 'evt.toAfter': 'Đến phải sau Từ.',
    // [2026-12-30 06:44 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 G5 — p3b Dead tab
    'evt.tab.receivers': 'Nơi nhận', 'evt.tab.dead': 'Hết lượt',
    'dead.hint': 'Lượt giao đã hết lượt thử, sự kiện mới trước, 50 dòng một trang. Không có dữ liệu của sự kiện. Nguồn: GET /api/v1/system/events/dead (core.events.dead).',
    'dead.h.at': 'Lúc hết lượt', 'dead.h.consumer': 'Nơi nhận', 'dead.h.type': 'Sự kiện', 'dead.h.subject': 'Chủ thể', 'dead.h.attempts': 'Số lần thử', 'dead.h.error': 'Lỗi cuối',
    'dead.unknownAt': 'trước khi lõi ghi lại', 'dead.filter': 'Nơi nhận: {c}', 'dead.all': 'Mọi nơi nhận', 'dead.more': 'Tải thêm 50', 'dead.end': 'Hết danh sách.',
    'dead.empty': 'Không có lượt giao hết lượt', 'dead.emptyHint': 'Mọi lượt giao ở đơn vị này đã xử lý xong hoặc đang được thử.', 'dead.emptyOne': 'Không có lượt giao hết lượt của {c}',
    'dead.details': 'Chi tiết', 'dead.sheet': 'Lượt giao hết lượt', 'dead.event': 'Mã sự kiện', 'dead.noPayload': 'Không hiện dữ liệu của sự kiện ở đây.',
    'dead.replay': 'Phát lại nơi nhận này…', 'dead.open': 'Xem {n} lượt hết lượt của {c}', 'close': 'Đóng',
    // [2026-12-30 07:02 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 G6 — p3c Recent tab
// [2026-12-30 07:09 PM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-09 m1–m5
    // [2026-12-30 07:35 PM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-09 m1–m5 — mig.hint names the route /api/v1/migrations/plan (moved out of /console/ by #1252)
    'nav.migrations': 'Migration', 'mig.title': 'Migration', 'mig.hint': 'Tệp migration chờ áp và bản nháp đang chờ, kèm nhận định apply sẽ dùng. Cùng bản quét với bizcity migrate plan. Nguồn: GET /api/v1/migrations/plan (core.migrations.plan).',
    'mig.new': 'Collection mới…', 'mig.apply': 'Áp…', 'mig.change': 'Đổi trường…',
    'mig.h.file': 'Tệp', 'mig.h.verdict': 'Nhận định', 'mig.h.statements': 'Câu lệnh', 'mig.h.todo': 'Cần làm',
    'mig.v.pending': 'chờ', 'mig.v.refused': 'từ chối', 'mig.v.reviewed': 'đã duyệt', 'mig.v.legacy': 'cũ',
    'mig.todo.pending': 'Không cần: sẽ chạy.', 'mig.todo.refused': 'Xoá dữ liệu. Sao lưu, thêm -- bizcity:destructive-reviewed <lý do> trong tệp, hoặc bỏ tệp. Áp bị khoá tới lúc đó.',
    'mig.todo.reviewed': 'Đã duyệt: {r}', 'mig.todo.legacy': 'Tệp cũ, chạy như trước.', 'mig.waiting': 'Bản nháp đang chờ', 'mig.waitingHint': 'Tệp .sql.draft chưa được áp tới khi Áp (dev) đổi tên nó hoặc bạn đổi tên tay.',
    'mig.empty': 'Không có gì để đổi', 'mig.emptyHint': 'Không có migration chờ và không có bản nháp: CSDL khớp với các tệp migration.',
    'mig.blocked': 'Áp bị khoá: {n} tệp bị từ chối', 'mig.prod': 'Production: Khai báo và Plan vẫn dùng được; áp chạy ở job triển khai bằng vai migration:', 'mig.writeLock': 'Cần devtools:write.',
    'mig.sheet': 'Collection mới · bản nháp', 'mig.sheetEdit': 'Đổi {k} · bản nháp', 'mig.step1': '① Khai báo', 'mig.step2': '② Plan', 'mig.step3': '③ Áp',
    'mig.defineHint': 'Bước này không ghi gì: máy chủ dựng khai báo và bản nháp migration theo lược đồ đang chạy (chỉ đọc).',
    'mig.key': 'Khoá (module.tên)', 'mig.label': 'Nhãn', 'mig.table': 'Bảng (suy từ khoá)', 'mig.archive': 'Lưu trữ thay cho xoá (khôi phục được)',
    'mig.fields': 'Trường', 'mig.f.name': 'Tên', 'mig.f.kind': 'Kiểu', 'mig.f.label': 'Nhãn', 'mig.f.required': 'Bắt buộc', 'mig.f.search': 'Tìm', 'mig.f.default': 'Mặc định',
    'mig.f.values': 'Giá trị (cách nhau dấu phẩy)', 'mig.f.to': 'Trỏ tới (module.tên)', 'mig.f.remove': 'Bỏ trường {n}', 'mig.addField': '+ Thêm trường', 'mig.system': 'id, tenant_id, created_by, created_at, updated_at, archived_at được thêm sẵn.',
    'mig.read': 'Quyền đọc', 'mig.write': 'Quyền ghi (trống = chỉ đọc)', 'mig.code': 'Khai báo (mã)', 'mig.codeHint': 'Xem trước; máy chủ trả đúng văn bản cùng bản nháp.',
    'mig.build': 'Dựng bản nháp →', 'mig.back': '← Quay lại', 'mig.next': 'Sang bước áp →', 'mig.applyN': 'Áp {n}',
    'mig.e.key': 'Dùng module.tên: chữ thường, số, gạch ngang.', 'mig.e.label': 'Bắt buộc.', 'mig.e.name': 'Chữ thường, số và _, bắt đầu bằng chữ.', 'mig.e.reserved': '{n} là cột hệ thống.',
    'mig.e.dup': 'Trường {n} xuất hiện hai lần.', 'mig.e.values': 'Kiểu enum cần giá trị.', 'mig.e.to': 'Kiểu ref cần module.tên.', 'mig.e.default': 'Không phải số.', 'mig.e.perm': 'Dùng vùng:động-từ, ví dụ documents:read.',
    'mig.e.fields': 'Cần ít nhất một trường.', 'mig.e.archiveWrite': 'Lưu trữ cần quyền ghi.',
    'mig.noChange': 'Không có gì để đổi: mô hình và CSDL đã khớp.', 'mig.refusals': 'Bản nháp từ chối', 'mig.refusalsLock': 'Bản nháp từ chối {n} thay đổi: bỏ hay đổi tên trường phải làm tay. Áp bị khoá.',
    'mig.sql': 'SQL bản nháp', 'mig.sqlHint': 'Chỉ xem. Sao chép hoặc tải về; sửa SQL trong tệp.', 'mig.copy': 'Sao chép', 'mig.copied': 'Đã sao chép.', 'mig.download': 'Tải .sql.draft',
    'mig.notes': 'Ghi chú', 'mig.statements': '{n} câu lệnh',
    'mig.confirmHint': 'Ghi tệp bản nháp, đổi tên nó và áp mọi migration đang chờ. Màn này không hoàn tác thay đổi lược đồ.',
    'mig.typeTable': 'Gõ tên bảng để xác nhận: {t}', 'mig.typeApply': 'Gõ apply để xác nhận', 'mig.password': 'Mật khẩu của bạn (máy chủ hỏi lại cho thay đổi rủi ro cao)', 'mig.wrongPassword': 'Sai mật khẩu.',
    'mig.applied': 'Đã áp: {f}.', 'mig.appliedNone': 'Đã áp: không có gì chờ.', 'mig.restart': 'Khởi động lại app với {f} trong danh sách entities: collection khi đó trả lời qua REST, MCP và SDK.', 'mig.copyCode': 'Đưa khai báo này vào app (máy chủ không đặt thư mục collection):',
    'mig.stale': 'Plan đã đổi từ lúc bạn xem (tệp được thêm, xoá hoặc sửa). Chưa áp gì.', 'mig.backToPlan': 'Về plan',
    'mig.refused': 'Đã dừng: {f} xoá dữ liệu và chưa có dấu duyệt. Chưa áp gì.', 'mig.pendingFirst': 'Áp các migration đang chờ trước ({f}); bản nháp sẽ lặp lại chúng.',
    'mig.draftWaiting': 'Đã có một bản nháp đang chờ: áp hoặc xoá nó rồi dựng lại.', 'mig.devOnly': 'Chỉ có ở hồ sơ dev. Ở đây: {r}',
    'evt.tab.recent': 'Gần đây', 'recent.hint': 'Sự kiện miền mới nhất của đơn vị, mới trước, 50 dòng một trang. Chỉ thông tin mô tả, không có dữ liệu của sự kiện. Nguồn: GET /api/v1/system/events/recent (core.events.recent).',
    'recent.h.at': 'Lúc', 'recent.h.type': 'Loại', 'recent.h.subject': 'Chủ thể', 'recent.h.source': 'Module phát', 'recent.h.actor': 'Người gây ra', 'recent.h.deliveries': 'Lượt giao',
    'recent.pending': 'chờ {n}', 'recent.done': 'xong {n}', 'recent.dead': 'hết lượt {n}', 'recent.skipped': 'bỏ qua {n}', 'recent.none': 'không có nơi nhận',
    'recent.filter': 'Loại: {t}', 'recent.all': 'Mọi loại', 'recent.byType': 'Chỉ {t}',
    'recent.empty': 'Chưa có sự kiện miền nào', 'recent.emptyHint': 'Sự kiện hiện ở đây khi một module phát (emitEvent).', 'recent.emptyOne': 'Không có sự kiện loại {t}',
    'recent.live': 'Tự làm mới mỗi 5 s', 'recent.paused': 'Đã dừng', 'recent.hidden': 'Tạm dừng khi tab bị ẩn', 'recent.failed': 'Đã dừng vì lỗi',
    'recent.pause': 'Tạm dừng', 'recent.resume': 'Tiếp tục', 'recent.updated': 'Cập nhật {t}',
    // [2026-12-29 03:17 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 — p5 · p6 API Playground
    'nav.playground': 'Thử API', 'pg.title': 'Thử API (Playground)', 'pg.find': 'Tìm một operation',
    'pg.hint': 'Lệnh chạy bằng phiên bạn đang đăng nhập; vé không bao giờ hiện và không có ô nhập khoá. Chỉ liệt kê operation trong tài liệu OpenAPI của chính bạn (GET /api/v1/openapi.json).',
    'pg.count': '{n} / {m} operation trong tài liệu OpenAPI của bạn', 'pg.empty': 'Không operation nào khớp', 'pg.emptyHint': 'Xoá ô tìm.', 'pg.none': 'Tài liệu OpenAPI của bạn không có operation nào.',
    'pg.pick': 'Chọn một operation trong danh sách.', 'pg.read': 'đọc', 'pg.write': 'ghi', 'pg.perm': 'Quyền {p}', 'pg.permYou': 'bạn có', 'pg.public': 'công khai',
    'pg.params': 'Tham số', 'pg.body': 'Thân lệnh theo schema', 'pg.optional': 'Trường tuỳ chọn: {f}', 'pg.auth': 'Authorization: Bearer · phiên của bạn (không hiện)',
    'pg.send': 'Gửi', 'pg.sendWrite': 'Gửi…', 'pg.curl': 'Chép lệnh curl', 'pg.curlHint': 'curl dùng $TOKEN, không bao giờ chèn vé của bạn.', 'pg.copied': 'Đã chép.',
    'pg.response': 'Kết quả', 'pg.status': '{s} · {ms} ms · yêu cầu {id}', 'pg.truncated': '… (cắt ở {n} ký tự)',
    'pg.need': 'Cần {f}.', 'pg.badJson': 'Thân lệnh không phải JSON hợp lệ: {m}', 'pg.bodyObj': 'Thân lệnh phải là một đối tượng JSON.',
    'pg.confirmTitle': 'Gửi lệnh ghi: {a}', 'pg.c.request': 'Yêu cầu', 'pg.c.action': 'Action', 'pg.c.tenant': 'Đơn vị', 'pg.c.as': 'Với tư cách', 'pg.c.key': 'Idempotency-Key', 'pg.c.keyNew': 'mới cho lần gửi này',
    'pg.c.warn': 'Không phải môi trường thử: lệnh này đổi dữ liệu thật của bản cài. Máy chủ kiểm lại quyền của bạn.', 'pg.sendNow': 'Gửi lệnh ghi',
    // [2026-12-29 03:27 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 — p4 Logs
    'nav.logs': 'Nhật ký', 'log.title': 'Nhật ký', 'log.requests': 'Yêu cầu', 'log.evidence': 'Bằng chứng',
    'log.hint': 'Các yêu cầu gần đây Bàn soi giữ lại (core.inspect.traces, devtools:read): cùng dữ liệu với thanh Bàn soi. Ở bản thật (sampled) không giữ câu SQL, chỉ dấu vân, bảng và thời gian. Log máy chủ ở trên máy chủ (stdout / LOG_DIR).',
    'log.h.when': 'Lúc', 'log.h.request': 'Yêu cầu', 'log.h.result': 'Kết quả', 'log.h.time': 'Thời gian', 'log.h.sql': 'SQL',
    'log.ok': 'ổn', 'log.error': '{n} lỗi', 'log.rejected': '{n} bị từ chối', 'log.empty': 'Chưa có yêu cầu nào được giữ', 'log.emptyHint': 'Dùng app rồi tải lại. Chế độ lấy mẫu chỉ giữ phần được lấy mẫu.',
    'log.off': 'Bàn soi đang tắt trên máy chủ này', 'log.offHint': 'Đặt INSPECTOR=sampled (bản thật) hoặc INSPECTOR=dev (máy phát triển) rồi khởi động lại.',
    'log.mode.dev': 'Bàn soi: dev · giữ mọi yêu cầu', 'log.mode.sampled': 'Bàn soi: sampled · chưa lấy mẫu', 'log.mode.on': 'Bàn soi: sampled · đang lấy {r} % tới {t}',
    'log.sample': 'Lấy mẫu 5 % trong 15 phút', 'log.stop': 'Dừng lấy mẫu', 'log.sampleSheet': 'Lấy mẫu 5 % yêu cầu trong 15 phút',
    'log.sampleBody': 'Bàn soi giữ 5 % yêu cầu trong 15 phút, chỉ trong bộ nhớ, không câu SQL, không dữ liệu khách. Cờ được ghi vào nhật ký kiểm toán.',
    'log.stopSheet': 'Dừng lấy mẫu ngay', 'log.stopBody': 'Bàn soi thôi giữ yêu cầu mới. Những gì đã giữ còn tới khi hết hạn.',
    'log.sampleDev': 'Lấy mẫu dành cho INSPECTOR=sampled (bản thật). Máy chủ này chạy Bàn soi ở chế độ dev: mọi yêu cầu đã được giữ.',
    'log.sampleHow': 'Gắn inspectSampleAction (@bizcity/platform/inspect/actions) vào createServer({ actions }); createServer chỉ gắn các action đọc.',
    'log.trace': 'Trace {t}', 'log.close': 'Đóng', 'log.status': 'Mã trả về', 'log.action': 'Action', 'log.spans': 'Span', 'log.events': 'Sự kiện', 'log.audit': 'Bằng chứng',
    'log.none': '—', 'log.pack': 'Tải gói truy vết', 'log.packHint': 'core.inspect.pack: một tệp JSON tái hiện yêu cầu, không dữ liệu khách.',
    'log.inBar': 'Mở trong thanh Bàn soi', 'log.gone': 'Yêu cầu này không còn được giữ (quá hạn giữ của Bàn soi, hoặc thuộc đơn vị khác).',
    // [2026-12-30 08:26 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 G7
    'ev.find': 'Mã bằng chứng', 'ev.open': 'Mở', 'ev.hint': 'Tra một bản ghi theo mã: GET /api/v1/evidence/:id (core.evidence.get, có kiểm băm).',
    'evl.hint': 'Các bản ghi bằng chứng, mới trước: GET /api/v1/evidence (core.evidence.list, devtools:read). Danh sách không có phần thay đổi; mở một dòng để xem kèm kiểm băm (core.evidence.get). Log máy chủ và log chạy không đi qua API.',
    'evl.action': 'Action', 'evl.actor': 'Ai', 'evl.ok': 'Kết quả', 'evl.from': 'Từ', 'evl.to': 'Đến', 'evl.any': 'mọi', 'evl.okTrue': 'thành công', 'evl.okFalse': 'bị từ chối',
    'evl.apply': 'Lọc', 'evl.clear': 'Bỏ lọc', 'evl.fromTo': '"Từ" phải trước "Đến".', 'evl.actorHint': 'loại:id, ví dụ user:4',
    'evl.h.seq': '#', 'evl.h.at': 'Lúc', 'evl.h.actor': 'Ai', 'evl.h.action': 'Action', 'evl.h.object': 'Đối tượng', 'evl.h.result': 'Kết quả',
    'evl.open': 'Mở', 'evl.more': 'Tải thêm 50', 'evl.end': 'Hết bản ghi.', 'evl.empty': 'Chưa có bằng chứng', 'evl.emptyOne': 'Không có bằng chứng khớp bộ lọc',
    'evl.emptyHint': 'Mỗi lệnh ghi máy chủ nhận hay từ chối đều được ghi ở đây cùng người làm.', 'evl.listDenied': 'Danh sách cần devtools:read; mở theo mã vẫn dùng được.',
    'ev.badId': 'Mã bằng chứng là một số nguyên.', 'ev.h.at': 'Lúc', 'ev.h.actor': 'Ai', 'ev.h.action': 'Action', 'ev.h.object': 'Đối tượng', 'ev.h.request': 'Yêu cầu', 'ev.h.result': 'Kết quả', 'ev.h.chain': 'Chuỗi', 'ev.h.changes': 'Thay đổi',
    'ev.valid': 'băm đúng · nối đúng', 'ev.broken': 'băm không khớp', 'ev.unlinked': 'băm đúng · không nối với dòng trước', 'ev.legacy': 'trước khi có chuỗi băm',
    'live.on': 'Trực tiếp', 'live.new': 'Trực tiếp · {n} mới', 'live.connecting': 'Đang nối…', 'live.reconnecting': 'Đang nối lại…', 'live.off': 'Tắt trực tiếp',
    'live.hint': 'Thông báo của chính bạn khi vừa tới (GET /api/v1/notifications/stream). Sự kiện miền chưa có luồng trực tiếp (G6).',
    'live.absent': 'Máy chủ này không gắn luồng thông báo. Gắn bằng mountNotificationStreamRoutes(app) trong createServer({ extend }).',
    'live.session': 'Luồng đã đóng: phiên của bạn đã hết. Đăng nhập lại.', 'live.denied': 'Luồng cần một người đăng nhập (không phải khoá API).',
    'live.last': 'Mới nhất: {t}', 'live.retry': 'Thử lại sau {s} giây.', 'live.reset': 'Có thông báo cũ hơn mức luồng giữ; số liệu đã tải lại.',
    'ops.confirm': 'Tôi hiểu thao tác này đổi dữ liệu', 'ops.mountHow': 'Gắn {set} vào createServer({ actions }).', 'ops.notMounted': 'Máy chủ này không gắn.',
    // [2026-12-29 11:07 AM Johnny Chu - Chu Hoàng Anh] OB-L1 OB03-R3 — words of the rules editor (r1…r5)
    'rr.src': 'khai theo thao tác (OB03-R2)', 'rr.iso': 'Cách ly đơn vị', 'rr.isoOn': 'luôn bật', 'rr.edit': 'Sửa luật…', 'rr.editing': 'Đang sửa',
    'rr.legend': '✓ được cấp · — không cấp (đóng mặc định) · ✗ bị luật Cấm gỡ. Nguồn: GET /api/v1/roles/matrix.',
    'rr.op.delete': 'delete = lưu trữ', 'rr.na': 'không sinh',
    'rr.place': 'Vai giữ ở đâu', 'rr.placeHint': 'Người được gán vai ở một chi nhánh chỉ thấy và mở dòng của chi nhánh đó; gán cho cả đơn vị thì thấy hết. Lần gán sửa ở màn Người dùng, không ở đây.',
    'rr.cond': 'Điều kiện của luật', 'rr.condBadge': 'chỉ đọc', 'rr.condHint': '"Chỉ dòng tôi lập" và "chứng từ N ngày gần đây" máy chủ hiểu, ở danh sách và từng dòng. Lưu điều kiện chờ bản sau; không sửa ở đây.',
    'rr.noAccess': 'Không có luật để sửa ở đây', 'rr.noAccessHint': 'Bộ sưu tập này khai quyền đọc / ghi, không theo thao tác. Luật của nó là {r} / {w}; sửa ở màn Vai.',
    'rr.noCustom': 'Chưa có vai riêng', 'rr.noCustomHint': 'Chỉ có vai hệ thống; chúng định nghĩa trong mã và bị khoá. Tạo vai ở màn Vai rồi cấp quyền ở đây.',
    'rr.readOnly': 'Bạn chỉ xem', 'rr.pick': 'Vai cần sửa', 'rr.unsaved': '{n} thay đổi chưa lưu',
    'rr.lockNote': 'Vai hệ thống định nghĩa trong mã, khoá ở đây. Bấm ô chỉ đánh dấu; chưa lưu gì cho tới khi xác nhận.',
    'rr.sheet': 'Sửa {r}', 'rr.stepChoose': '① Chọn', 'rr.stepConfirm': '② Xác nhận', 'rr.grant': 'Cấp {p}', 'rr.revoke': 'Gỡ cấp {p}',
    'rr.reason': 'Lý do * (3–500 ký tự, ghi vào lịch sử vai)', 'rr.reasonShort': 'Viết lý do, 3 đến 500 ký tự.', 'rr.nothing': 'Đánh dấu ít nhất một ô.',
    'rr.via': 'Lưu qua core.roles.update (PATCH /api/v1/roles/{r}, phiên bản {v}). Cần users:write. Không có đường ghi khác.',
    'rr.review': 'Xem lại {n} thay đổi →', 'rr.confirm': 'Xác nhận thay đổi của {r}', 'rr.before': 'Trước', 'rr.after': 'Sau',
    'rr.people': '{n} người giữ vai này. Lưu xong, thay đổi có hiệu lực từ yêu cầu kế tiếp của mỗi người.', 'rr.archive': 'Lưu trữ không phải xoá cứng; dòng đã lưu trữ khôi phục được.',
    'rr.back': '← Quay lại', 'rr.save': 'Lưu {n} thay đổi',
    'rr.password': 'Mật khẩu của bạn', 'rr.passwordHint': 'Thay đổi này mở quyền rủi ro cao. Nhập lại mật khẩu (hiệu lực 10 phút) rồi lưu lại.', 'rr.wrongPw': 'Sai mật khẩu. Thử lại.',
    'rr.saved': 'Đã lưu: {r} giờ là phiên bản {v}.', 'rr.stale': 'Người khác vừa sửa vai này', 'rr.staleHint': 'Chưa lưu gì. Tải lại vai, xem thay đổi của họ rồi đánh dấu lại.', 'rr.reload': 'Tải lại vai',
    'rr.forbidden': 'Không được phép', 'rr.forbiddenHint': 'Máy chủ từ chối: vai của bạn thiếu quyền này, hoặc luật vượt quá phần bạn được cấp.',
    'rr.lock.na': 'Bộ sưu tập không sinh thao tác này.', 'rr.lock.system': 'Vai hệ thống, định nghĩa trong mã: không sửa ở đây.',
    'rr.lock.deny': 'Bị luật Cấm {by} gỡ: luật Cấm sửa ở màn Vai.', 'rr.lock.base': 'Đến từ vai gốc: sửa ở màn Vai.',
    'rr.lock.implied': 'Có nhờ quyền khác kéo theo, không phải luật riêng.', 'rr.lock.restriction': 'Vai hạn chế: chỉ nhận luật Cấm.',
    yes: 'có', no: 'không', cancel: 'Huỷ',
  },
};

/** Translate `key` with `{name}` parameters; unknown locale ⇒ English, unknown key ⇒ the key. */
export function tr(locale, key, params = {}) {
  const s = (MSG[locale] ?? MSG.en)[key] ?? MSG.en[key] ?? key;
  return s.replace(/\{(\w+)\}/g, (_, n) => (params[n] === undefined ? `{${n}}` : String(params[n])));
}

// [2026-12-29 11:14 AM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 — p2 Jobs (#/jobs) and p3 Events (#/events)
// [2026-12-30 12:51 AM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 G4 — p1 Files (#/files?target=&id=)
const PAGES = new Set(['collections', 'modules', 'migrations', 'users', 'roles', 'rules', 'settings', 'api', 'jobs', 'events', 'playground', 'logs', 'files']);
const FILE_TARGET = /^[a-z][a-z0-9._-]{0,63}$/; // same as the core's upload target key
const FILE_RECORD = /^[A-Za-z0-9_.:-]{1,64}$/;
const TABS = new Set(['records', 'schema', 'rules']);
const KEY = /^[a-z][a-z0-9-]*\.[a-z][a-z0-9_.-]*$/;

/**
 * Hash ⇒ route. `#/collections?q=x` · `#/c/<entity>/<records|schema|rules>[/new|/<id>[/edit]]` · `#/modules` · … Anything else ⇒ collections.
 * The URL is the only source of where the user is: F5 or a copied link lands on the same screen.
 */
// [2026-12-30 06:44 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 G5 — p3b Dead tab: a receiver id (subscriber or job id) as the core accepts it (3–200 chars)
const CONSUMER = /^[A-Za-z0-9][A-Za-z0-9._:-]{2,199}$/;
// [2026-12-30 07:09 PM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-09 m1–m5: the server's own rules for a collection spec (packages/platform/src/core/migration-console.ts), checked here first so a mistake is said under its field
const MIG_KEY = /^[a-z][a-z0-9-]*\.[a-z][a-z0-9-]*$/;
const MIG_NAME = /^[a-z][a-z0-9_]{0,62}$/;
const MIG_PERM = /^[a-z][a-z0-9-]*:[a-z][a-z0-9-]*$/;
const MIG_RESERVED = new Set(['id', 'tenant_id', 'archived_at', 'created_by', 'created_at', 'updated_at']);
// [2026-12-30 07:02 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 G6 — p3c Recent tab: an event type as event_outbox accepts it (module.entity.verb, at least three parts)
const EVENT_TYPE = /^[a-z][a-z0-9-]*(\.[a-z0-9-]+){2,}$/;
// [2027-01-01 01:29 AM Johnny Chu - Chu Hoàng Anh] LEAN-AUDIT SW-11 — one reader and one writer per page (parseRoute / routeHash were single functions of cognitive complexity 63 / 69); same routes and hashes
const TRACE_ID = /^[0-9a-f]{32}$/;
const EVIDENCE_ID = /^\d{1,19}$/;
/** `{ [key]: value }` when the value has the shape, else nothing. */
const only = (key, value, shape) => (shape.test(value) ? { [key]: value } : {});

/** The record part of `#/c/<entity>/records/…`: list, new, edit or detail. */
function recordsView(id, last) {
  if (id === 'new') return { view: 'form' };
  if (id && last === 'edit') return { view: 'form', id };
  return id ? { view: 'detail', id } : { view: 'list' };
}
function collectionRoute({ parts, q }) {
  const [, entity = '', tab = 'records', id, last] = parts;
  if (!KEY.test(entity) || !TABS.has(tab)) return null;
  const r = { page: 'collection', entity, tab };
  return tab === 'records' ? { ...r, ...recordsView(id, last), q } : r;
}
// [2026-12-29 03:17 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 — p5 · p6 API Playground: the picked operation lives in the URL (`op`)
function playgroundRoute({ q, u }) {
  const op = u.get('op') ?? '';
  return { page: 'playground', q, ...(op ? { op } : {}) };
}
// [2026-12-29 03:27 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 — p4 Logs: the tab, the opened trace and the evidence id live in the URL
// [2026-12-30 08:26 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 G7 — p4b: the list filters live in the URL too (action, actor, ok, from, to as typed in the date-time boxes)
function logsRoute({ q, u }) {
  if (u.get('tab') !== 'evidence') return { page: 'logs', q, tab: 'requests', ...only('trace', u.get('trace') ?? '', TRACE_ID) };
  return { page: 'logs', q, tab: 'evidence', ...only('ev', u.get('ev') ?? '', EVIDENCE_ID), ...evidenceFiltersOf(u) };
}
// [2026-12-30 12:51 AM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 G4 — p1 Files: the picked target and record live in the URL
function filesRoute({ u }) {
  const target = u.get('target') ?? '';
  if (!FILE_TARGET.test(target)) return { page: 'files' };
  return { page: 'files', target, ...only('id', u.get('id') ?? '', FILE_RECORD) };
}
// [2026-12-30 06:44 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 G5 — p3b Dead tab: #/events?tab=dead&consumer=<receiver>; any other tab is the receivers list (#/events)
// [2026-12-30 07:02 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 G6 — p3c Recent tab: #/events?tab=recent&type=<event type>
function eventsRoute({ q, u }) {
  const tab = u.get('tab');
  if (tab === 'recent') return { page: 'events', q, tab, ...only('type', u.get('type') ?? '', EVENT_TYPE) };
  if (tab === 'dead') return { page: 'events', q, tab, ...only('consumer', u.get('consumer') ?? '', CONSUMER) };
  return { page: 'events', q };
}
// [2026-12-30 07:09 PM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-09 m1–m5: #/migrations?collection=<key> opens the draft sheet on an existing collection (Q4)
const migrationsRoute = ({ q, u }) => ({ page: 'migrations', q, ...only('collection', u.get('collection') ?? '', MIG_KEY) });
// [2026-12-31 01:57 AM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-04 users — #/users?<list query of core.users.list> (the web-shell Users screen keeps its own query) and #/users/<id> (one user)
function usersRoute({ parts, q, query }) {
  if (USER_ID.test(parts[1] ?? '')) return { page: 'users', q, id: parts[1] };
  return { page: 'users', q, ...(query ? { search: `?${query}` } : {}) };
}
// [2026-12-31 02:14 AM Johnny Chu - Chu Hoàng Anh] OB-L4 ROLES — #/roles?role=…&view=…&q=… (the web-shell Roles screen keeps its own query)
const rolesRoute = ({ q, query }) => ({ page: 'roles', q, ...(query ? { search: `?${query}` } : {}) });

/** First path segment ⇒ reader; a reader answers null when the rest of the path is not its shape. */
const READERS = new Map([['c', collectionRoute], ['playground', playgroundRoute], ['logs', logsRoute], ['files', filesRoute],
  ['events', eventsRoute], ['migrations', migrationsRoute], ['users', usersRoute], ['roles', rolesRoute]]);

export function parseRoute(hash) {
  const [pathPart, query = ''] = String(hash ?? '').replace(/^#\/?/, '').split('?');
  const u = new URLSearchParams(query);
  const q = u.get('q') ?? '';
  const parts = pathPart.split('/').filter(Boolean).map((p) => decodeURIComponent(p));
  return READERS.get(parts[0])?.({ parts, q, query, u }) ?? { page: PAGES.has(parts[0]) ? parts[0] : 'collections', q };
}

const USER_ID = /^[0-9]{1,19}$/;

/** [2026-12-31 01:57 AM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-04 users — the menu shows a page only to who may open it: Users needs users:write (the core gates core.users.* with it); every other page as before. */
export function navVisible(page, perms) {
  // [2026-12-31 02:14 AM Johnny Chu - Chu Hoàng Anh] OB-L4 ROLES — Roles too: the core gates every core.roles.* with users:write
  return !(page === 'users' || page === 'roles') || can(perms, 'users:write');
}

// [2026-12-31 02:13 AM Johnny Chu - Chu Hoàng Anh] OB-L4 ROLES — the console menu (moved from app.mjs). The stamp above that says L-310 means L-312 (the LOI-DA-GAP row).
/** The console menu: [group label key, [[page, label key], …]] in order. `navVisible` decides per person; the browser test holds every item. */
// [2026-12-31 01:59 AM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-04 users — L-310: the Access group had slipped into the line comment of the LF-09 stamp (#1277), so Users / Roles / Rules were missing from the menu
// [2026-12-30 07:10 PM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-09 m1–m5 — Migrations under Data
export const NAV = [['nav.data', [['collections', 'nav.collections'], ['modules', 'nav.modules'], ['migrations', 'nav.migrations']]],
  ['nav.access', [['users', 'nav.users'], ['roles', 'nav.roles'], ['rules', 'nav.rules']]],
  // [2026-12-29 11:15 AM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 — Operate group of the ops mockup (p2 Jobs, p3 Events)
  // [2026-12-30 12:52 AM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 G4 — p1 Files first in Operate (mockup order)
  ['nav.operate', [['files', 'nav.files'], ['jobs', 'nav.jobs'], ['events', 'nav.events'], ['logs', 'nav.logs'], ['playground', 'nav.playground']]], // [2026-12-29 03:18 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 — p5 Playground
  ['nav.instance', [['settings', 'nav.settings'], ['api', 'nav.api']]]];

/**
 * [2026-12-31 02:14 AM Johnny Chu - Chu Hoàng Anh] OB-L4 ROLES — call an action; when the core answers AUTH_STEP_UP_REQUIRED (a role change that opens a high-risk permission, #1163), ask the person for
 * their password with `ask({ wrong })`, send it to core.auth.step-up, then send the same call again. `ask` resolves to the password, or to '' / null
 * when the person cancels (then the first error is thrown). A wrong password asks again; any other error is thrown as is.
 */
export async function callWithStepUp(call, id, input, ask) {
  try { return await call(id, input); } catch (e) {
    if (saveOutcome(e) !== 'stepUp') throw e;
    let wrong = false;
    for (;;) {
      const pw = await ask({ wrong });
      if (!pw) throw e;
      try { await call('core.auth.step-up', { password: pw }); } catch (e2) { if (saveOutcome(e2) === 'stepUp') { wrong = true; continue; } throw e2; }
      return call(id, input);
    }
  }
}

/** `?a=b` from the pairs that have a value, or nothing. */
function queryOf(pairs) {
  const x = new URLSearchParams(pairs.filter(([, v]) => v)).toString();
  return x ? `?${x}` : '';
}
/** The query a web-shell screen keeps, with its leading `?`. */
function searchTail(search) {
  if (!search || search === '?') return '';
  return search.startsWith('?') ? search : `?${search}`;
}
function collectionHash(r, qs) {
  const tab = r.tab ?? 'records';
  const base = `#/c/${encodeURIComponent(r.entity)}/${tab}`;
  if (tab !== 'records') return base;
  if (r.view === 'form') return `${base}/${r.id ? `${encodeURIComponent(r.id)}/edit` : 'new'}${qs}`;
  if (r.view === 'detail' && r.id) return `${base}/${encodeURIComponent(r.id)}${qs}`;
  return `${base}${qs}`;
}
function logsHash(r) {
  const filters = r.tab === 'evidence' ? [['tab', 'evidence'], ['trace', r.trace], ...EV_FILTERS.map((k) => [k, r[k]])] : [['trace', r.trace]];
  return `#/logs${queryOf([...filters, ['ev', r.ev]])}`;
}
// [2026-12-30 06:44 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 G5 — p3b Dead tab · [2026-12-30 07:02 PM Johnny Chu - Chu Hoàng Anh] G6 — p3c Recent tab
function eventsHash(r) {
  if (r.tab === 'recent') return `#/events${queryOf([['tab', 'recent'], ['type', r.type]])}`;
  return r.tab === 'dead' ? `#/events${queryOf([['tab', 'dead'], ['consumer', r.consumer]])}` : null;
}
/** Page ⇒ writer; a writer answers null when the route is the plain `#/<page>`. */
const WRITERS = new Map([
  ['collection', collectionHash],
  ['logs', logsHash],
  ['events', eventsHash],
  ['users', (r) => (r.id ? `#/users/${encodeURIComponent(r.id)}` : `#/users${searchTail(r.search)}`)], // [2026-12-31 01:57 AM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-04 users
  ['roles', (r) => `#/roles${searchTail(r.search)}`], // [2026-12-31 02:14 AM Johnny Chu - Chu Hoàng Anh] OB-L4 ROLES
  ['files', (r) => `#/files${queryOf([['target', r.target], ['id', r.target && r.id]])}`],
  ['migrations', (r) => (r.collection ? `#/migrations${queryOf([['collection', r.collection]])}` : null)], // [2026-12-30 07:09 PM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-09 m1–m5
  ['playground', (r) => `#/playground${queryOf([['q', r.q], ['op', r.op]])}`],
]);

/** Route ⇒ hash (inverse of parseRoute). */
export function routeHash(r) {
  const qs = r.q ? `?q=${encodeURIComponent(r.q)}` : '';
  return WRITERS.get(r.page)?.(r, qs) ?? `#/${r.page}${qs}`;
}

/**
 * The four states of a block (o7) from one load: `loading` · `error` · `denied` (403) · `session` (401) · `empty` · `ready`.
 * `load` = { status: 'loading' | 'done' | 'failed', data?, error? }.
 */
export function viewState(load, isEmpty = (d) => Array.isArray(d) && d.length === 0) {
  if (!load || load.status === 'loading') return 'loading';
  if (load.status === 'failed') {
    const s = load.error?.status;
    if (s === 401 || load.error?.code === 'UNAUTHORIZED') return 'session';
    if (s === 403 || load.error?.code === 'FORBIDDEN') return 'denied';
    // [2026-12-28 11:23 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R2 — the OpenAPI document lists only what the caller may call: an action missing from it (client-side NOT_FOUND, status 0) is not callable by this user
    if (s === 0 && load.error?.code === 'NOT_FOUND') return 'denied';
    return 'error';
  }
  return isEmpty(load.data) ? 'empty' : 'ready';
}

/** Does the caller hold `perm`? `public` always; `*` or `<area>:*` grant every action of the area. */
export function can(perms, perm) {
  if (!perm || perm === 'public') return true;
  const set = new Set(perms ?? []);
  return set.has(perm) || set.has('*') || set.has(`${perm.split(':')[0]}:*`);
}

/** null when the button is usable, else `{ why, how }` for a locked button (R-UX-8). */
export function lockReason(locale, perms, perm) {
  return can(perms, perm) ? null : { why: tr(locale, 'lock.perm', { p: perm }), how: tr(locale, 'lock.permHow') };
}

/** Rows of o2 (Collections) from `core.meta.entities`, the screens list and the route table. Filter by `q` (label or key). */
export function collectionRows(entities, screens, routes, q = '') {
  const withScreen = new Set((screens ?? []).map((s) => s.entity ?? s.key));
  const needle = q.trim().toLowerCase();
  return (entities ?? []).filter((e) => !needle || `${e.label} ${e.key}`.toLowerCase().includes(needle)).map((e) => {
    const list = e.actions?.list ? routes?.[e.actions.list] : undefined;
    return {
      key: e.key, label: e.label, module: e.key.split('.')[0], fields: (e.fields ?? []).map((f) => f.name), lifecycle: e.lifecycle ?? '—',
      read: e.permissions?.read ?? '—', write: e.permissions?.write ?? '—', http: list ? `${list.method} ${list.path}` : null, screen: withScreen.has(e.key),
    };
  });
}

/** Rows of o4 (Schema): fields, then each generated action with its route (or null: not callable by you). */
export function schemaRows(entity, routes) {
  const fields = (entity?.fields ?? []).map((f) => ({
    name: f.name, label: f.label, kind: f.kind, required: !!f.required, limit: f.max ?? null, search: !!f.search, list: f.list !== false,
    flags: [f.unique && 'unique', f.sensitive && 'sensitive', f.values && `values: ${f.values.join(', ')}`].filter(Boolean),
  }));
  const actions = Object.entries(entity?.actions ?? {}).map(([verb, id]) => ({ verb, id, route: routes?.[id] ? `${routes[id].method} ${routes[id].path}` : null }));
  return { fields, actions, extensions: entity?.extensions ?? [] };
}

const READ_VERBS = new Set(['get', 'list', 'export']);
/** Rows of o5 (Rules): each generated action, the permission it needs, and whether the signed-in user holds it. */
export function ruleRows(entity, perms) {
  return Object.entries(entity?.actions ?? {}).map(([verb, id]) => {
    const needs = READ_VERBS.has(verb) ? entity.permissions?.read : entity.permissions?.write;
    return { verb, id, needs: needs ?? '—', you: can(perms, needs) };
  });
}

// [2026-12-29 02:30 AM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R2b — o2 count cell from a list page's meta (OB-L2 G2): exact · "about" (planner estimate) · "at least" (capped)
// [2026-12-29 04:00 AM Johnny Chu - Chu Hoàng Anh] OB-L4 I18N-F1 — the number is written by the caller's shared formatter (web-shell `num`), never toLocaleString here (R-STD-I18N-10)
/** Text of the o2 row-count cell from `meta` of a list page read with `count=estimate`; `null` meta (no list route, or read failed) ⇒ '—'. `fmt` writes the number in the UI language. */
export function countCell(locale, meta, fmt) {
  if (!meta || typeof meta.total !== 'number') return { text: '—', title: tr(locale, 'col.rows.none'), kind: 'none' };
  const n = fmt(meta.total);
  if (meta.totalCapped) return { text: `≥ ${n}`, title: tr(locale, 'col.rows.capped', { n }), kind: 'capped' };
  if (meta.totalExact === false) return { text: `~${n}`, title: tr(locale, 'col.rows.est', { n }), kind: 'estimate' };
  return { text: n, title: n, kind: 'exact' };
}

// [2026-12-29 02:30 AM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R2b — o5 one column per role from core.roles.effective: granted (✓), denied by a Deny rule (✗ + rule), not held (✗)
/** Columns of o5 from `core.roles.effective` (active roles only) and, per rule row, each role's answer for the permission the row needs. */
export function roleColumns(entity, roles) {
  const cols = (roles ?? []).filter((r) => r.isActive !== false).map((r) => ({ key: r.key, label: r.label, admin: !!r.admin }));
  const rows = Object.entries(entity?.actions ?? {}).map(([verb, id]) => {
    const needs = READ_VERBS.has(verb) ? entity.permissions?.read : entity.permissions?.write;
    const by = {};
    for (const r of (roles ?? []).filter((x) => x.isActive !== false)) {
      const denied = (r.denied ?? []).find((d) => d.key === needs);
      by[r.key] = !needs ? { cell: 'na' } : denied ? { cell: 'denied', deniedBy: denied.deniedBy } : (r.permissions ?? []).some((p) => p.key === needs) ? { cell: 'yes' } : { cell: 'no' };
    }
    return { verb, id, needs: needs ?? '—', by };
  });
  return { cols, rows };
}

/** Rows of o6 (Modules) from `core.module.list`; Source / State stay pending until the API returns them (G1). Lock reasons for the toggle. */
export function moduleRows(locale, modules, perms) {
  return (modules ?? []).map((m) => {
    const lock = m.required ? { why: tr(locale, 'lock.required'), how: tr(locale, 'lock.requiredHow', { by: (m.requiredBy ?? []).join(', ') || '—' }) } : lockReason(locale, perms, 'settings:write');
    return {
      key: m.key, label: m.label, version: m.version, installed: m.installed ?? '—', registry: m.registryStatus ?? '—', enabled: !!m.enabled, required: !!m.required,
      health: m.health ? (m.health.ok ? 'ok' : 'bad') : null, healthDetail: m.health?.detail ?? null, lock,
      // [2026-12-31 12:46 AM Johnny Chu - Chu Hoàng Anh] OB-L4 G1 — source / digest / lock date / degraded from core.module.list; an older core sends none (source null)
      source: m.source ?? null, digest: shortDigest(m.artifact?.sha256), lockedAt: m.artifact?.lockedAt ?? null,
      degraded: (m.degraded ?? []).map((d) => `${d.why} (${d.need}: ${d.mode})`),
    };
  });
}

// [2026-12-31 12:46 AM Johnny Chu - Chu Hoàng Anh] OB-L4 G1 — `sha256:9f3c…a1`: enough to compare with the lock by eye
/** Short form of a code digest, or null. */
export function shortDigest(sha) {
  const m = /^sha256:([0-9a-f]{64})$/.exec(sha ?? '');
  return m ? `sha256:${m[1].slice(0, 4)}…${m[1].slice(-2)}` : null;
}

/** Rows of the modules the server did not load (core.module.list `notLoaded`), each with how to fix it. */
export function notLoadedRows(locale, list) {
  return (list ?? []).map((x) => ({
    key: x.key, source: x.source, version: x.version ?? null, digest: shortDigest(x.sha256), reason: x.reason,
    fix: x.source === 'artifact' ? tr(locale, 'mod.fixArtifact', { f: `${x.key}-${x.version ?? '<version>'}.tgz` }) : tr(locale, 'mod.fixStatic'),
  }));
}

/** Route table from an OpenAPI document of the core (`x-bizcity-action` on each operation). */
export function apiRows(routes) {
  return Object.entries(routes ?? {}).map(([id, r]) => ({ id, method: r.method, path: r.path })).sort((a, b) => a.id.localeCompare(b.id));
}

// [2026-12-29 11:14 AM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 — p2 Jobs / p3 Events (docs/ui/CONSOLE-OPS.md, approved 2026-12-29). Reads and writes only through the core's own actions
//   (core.jobs.list / run, core.events.status / replay) that the APP mounts; the console never mounts them and adds no write path.
const OPS_SET = { 'core.jobs': 'JOBS_ACTIONS', 'core.events': 'EVENTS_ACTIONS' };
// [2026-12-29 03:27 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 — p4 Logs: the inspector reads come with createServer; the sample write and evidence are mounted by the app
const OPS_ONE = { 'core.inspect.sample': 'inspectSampleAction', 'core.evidence.get': 'EVIDENCE_ACTIONS',
  'core.events.dead': 'EVENTS_READ_ACTIONS', 'core.events.recent': 'EVENTS_READ_ACTIONS' }; // [2026-12-30 06:44 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 G5 — p3b Dead tab: createServer({ console }) mounts these; an older core lacks them
const setOf = (id) => OPS_ONE[id] ?? OPS_SET[id.split('.').slice(0, 2).join('.')] ?? id;

/** Can the caller use `id`? `ok` · `denied` (no `perm`: the OpenAPI document leaves it out) · `absent` (permission held, the server does not mount it). */
export function opsAvailability(routes, perms, id, perm) {
  if (routes?.[id]) return 'ok';
  return can(perms, perm) ? 'absent' : 'denied';
}

/** How a lock reads when an action is not mounted: the set the app mounts. */
export function notMountedLock(locale, id) {
  return { why: tr(locale, 'ops.notMounted'), how: tr(locale, 'ops.mountHow', { set: setOf(id) }) };
}

const hh = (n) => `${String(n).padStart(2, '0')}:00`;
/** Words for a schedule's `every` (core.jobs.list). */
export function everyText(locale, every) {
  if (every === null || every === undefined) return '—';
  if (every === 'hourly' || every === 'daily') return tr(locale, `every.${every}`);
  if (typeof every.dailyAt === 'number') return tr(locale, 'every.dailyAt', { h: hh(every.dailyAt) });
  if (typeof every.weekly === 'number') return tr(locale, 'every.weekly', { d: every.weekly }) + (typeof every.at === 'number' ? ` ${hh(every.at)}` : '');
  if (typeof every.monthly === 'number') return tr(locale, 'every.monthly', { d: every.monthly }) + (typeof every.at === 'number' ? ` ${hh(every.at)}` : '');
  if (every.cron) return tr(locale, 'every.cron', { c: every.cron }) + (every.tz ? ` (${every.tz})` : '');
  return '—';
}

/** Rows of p2 from core.jobs.list. `run`: null for a job (the app enqueues it), `{ ok: true }` or `{ lock }` for a schedule. */
export function jobRows(locale, items, perms, routes) {
  return (items ?? []).map((j) => {
    let run = null;
    if (j.kind === 'schedule') {
      const lock = !routes?.['core.jobs.run'] ? (can(perms, 'settings:write') ? notMountedLock(locale, 'core.jobs.run') : lockReason(locale, perms, 'settings:write')) : lockReason(locale, perms, 'settings:write');
      run = lock ? { lock } : { ok: true };
    }
    // [2026-12-30 01:45 AM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 cancel — a waiting run can be cancelled (core.jobs.cancel, settings:write); locked with the reason otherwise
    const cancel = j.pending > 0 ? (cancelLock(locale, perms, routes) ? { lock: cancelLock(locale, perms, routes) } : { ok: true }) : null;
    return { id: j.id, module: j.module, kind: j.kind, label: j.label, every: everyText(locale, j.every), pending: j.pending, retry: j.retry, dead: j.dead,
      lastDoneAt: j.lastDoneAt, lastError: j.lastError, run, cancel };
  });
}

// [2026-12-30 01:45 AM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 cancel — p2 cancel: lock, request and the server's refusals in words
/** null when "Cancel a run" is usable, else { why, how }: the app must mount core.jobs.cancel and the person needs settings:write. */
export function cancelLock(locale, perms, routes) {
  if (!can(perms, 'settings:write')) return lockReason(locale, perms, 'settings:write');
  return routes?.['core.jobs.cancel'] ? null : notMountedLock(locale, 'core.jobs.cancel');
}
const SLOT_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// [2027-01-01 02:30 AM Johnny Chu - Chu Hoàng Anh] LEAN-AUDIT SW-12 — the console's long decision chains split into small pure steps and lookup tables; same results
const trimmed = (v) => String(v ?? '').trim();
/** A sheet answer: a field to fix, or the request to send (`null` until it is complete and confirmed). */
const toFix = (error) => ({ error, request: null });
const toSend = (request) => ({ error: null, request });
function cancelProblem(ev, slot) {
  if (ev && slot) return 'job.oneOf';
  if (ev && !UUID_RE.test(ev)) return 'job.badEvent';
  return slot && !SLOT_RE.test(slot) ? 'job.badSlot' : null;
}
/** The core.jobs.cancel write of a sheet { id, eventId, slot, key, confirmed }: an error in words, or the request once exactly one run is named and the box is ticked. */
export function cancelRequest(locale, sheet) {
  const ev = trimmed(sheet?.eventId); const slot = trimmed(sheet?.slot);
  const problem = cancelProblem(ev, slot);
  if (problem) return toFix(tr(locale, problem));
  if (!(ev || slot) || !sheet.confirmed || !sheet.key || !sheet.id) return toSend(null);
  return toSend({ action: 'core.jobs.cancel', input: { id: sheet.id, ...(ev ? { eventId: ev } : { slot }) }, idempotencyKey: sheet.key });
}
/** A refused cancel in words: the run is not found, or no longer waiting (status, attempts); anything else keeps the server's message. */
export function cancelError(locale, err) {
  const { code, message, details } = err ?? {};
  if (code === 'NOT_FOUND') return tr(locale, 'job.err.notFound');
  if (code === 'CONFLICT' && details?.reason === 'JOB_RUN_NOT_PENDING') {
    const { status, attempts } = details;
    return tr(locale, 'job.err.notPending', { s: status ?? '—', n: attempts ?? 0 });
  }
  return message ?? String(err);
}

// [2026-12-30 06:44 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 G5 — p3b Dead tab: rows of core.events.dead. The error is cut to 200 characters in the table (the sheet shows the whole 500); deadAt null ⇒ "before this was recorded".
export function deadRows(locale, items) {
  return (items ?? []).map((x) => ({ key: `${x.eventId} ${x.consumer}`, eventId: x.eventId, consumer: x.consumer, type: x.type, subject: x.subject, attempts: x.attempts,
    deadAt: x.deadAt, at: x.deadAt ? null : tr(locale, 'dead.unknownAt'), error: x.lastError ?? null,
    errorShort: x.lastError ? (x.lastError.length > 200 ? `${x.lastError.slice(0, 199)}…` : x.lastError) : null }));
}

// [2026-12-30 07:02 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 G6 — p3c Recent tab: the poll period (owner 2026-12-30, option B: a paged read polled every 5 s, no stream contract)
export const RECENT_POLL_MS = 5000;
/** Rows of core.events.recent: page one (the polled one) first, then older pages, each event once. */
export function recentRows(locale, first, older = []) {
  const seen = new Set(); const out = [];
  for (const x of [...(first ?? []), ...(older ?? [])]) {
    if (seen.has(x.eventId)) continue; seen.add(x.eventId);
    const d = x.deliveries ?? { pending: 0, done: 0, dead: 0, skipped: 0 };
    out.push({ ...x, actor: `${x.actorKind}:${x.actorId}`, total: d.pending + d.done + d.dead + d.skipped, d });
  }
  return out;
}
/** What the poll line says: on · paused · hidden · failed. */
export function pollState(paused, failed, hidden) { return failed ? 'failed' : paused ? 'paused' : hidden ? 'hidden' : 'live'; }

/** Link of a "dead N" badge: the Dead tab filtered to that receiver (a job is a receiver too). */
export const deadHref = (consumer) => routeHash({ page: 'events', tab: 'dead', consumer });

/** Rows of p3 from core.events.status: every registered subscriber and every receiver with deliveries (a receiver no longer registered is marked). */
export function consumerRows(status) {
  const subs = new Map((status?.subscribers ?? []).map((x) => [x.id, x]));
  const counts = new Map((status?.consumers ?? []).map((c) => [c.consumer, c]));
  return [...new Set([...subs.keys(), ...counts.keys()])].sort().map((id) => {
    const c = counts.get(id);
    return { consumer: id, module: subs.get(id)?.module ?? id.split('.')[0], on: subs.get(id)?.on ?? [], pending: c?.pending ?? 0, done: c?.done ?? 0, dead: c?.dead ?? 0,
      oldestPendingAt: c?.oldestPendingAt ?? null, registered: subs.has(id) };
  });
}

/** The "Run now" write, or null until the confirmation box is ticked. `key` = the Idempotency-Key of this sheet (a retry inside the sheet reuses it). */
export function runRequest(sheet) {
  if (!sheet?.confirmed || !sheet.key || !sheet.id) return null;
  return { action: 'core.jobs.run', input: { id: sheet.id }, idempotencyKey: sheet.key };
}

const isoOf = (v) => { const d = new Date(v); return Number.isNaN(d.getTime()) ? null : d.toISOString(); };
/** The time window of a replay: `{ error }` for the field to fix, else `{ from, to }` in ISO form. */
function replayWindow(locale, sheet) {
  if (!trimmed(sheet?.from)) return { error: tr(locale, 'evt.needFrom') };
  const from = isoOf(sheet.from);
  if (!from) return { error: `${tr(locale, 'evt.from')}: ${tr(locale, 'evt.badTime')}` };
  const to = trimmed(sheet.to) ? isoOf(sheet.to) : undefined;
  if (to === null) return { error: `${tr(locale, 'evt.to')}: ${tr(locale, 'evt.badTime')}` };
  return to && to <= from ? { error: tr(locale, 'evt.toAfter') } : { from, to };
}
const filled = (key, v) => (trimmed(v) ? { [key]: v.trim() } : {});
/** The "Replay" write from the sheet's fields: `{ error }` for a field to fix, `{ request: null }` until confirmed, else `{ request }`. */
export function replayRequest(locale, sheet) {
  const { error, from, to } = replayWindow(locale, sheet);
  if (error) return toFix(error);
  if (!sheet.confirmed || !sheet.key) return toSend(null);
  const input = { consumer: sheet.consumer, from, ...(to ? { to } : {}), ...filled('type', sheet.type), ...filled('subject', sheet.subject) };
  return toSend({ action: 'core.events.replay', input, idempotencyKey: sheet.key });
}

// ---- OB03-R3 rules editor (docs/ui/CONSOLE-RULES.md, frames r1…r5) ------------------------------------------------------------------------
// [2026-12-29 11:04 AM Johnny Chu - Chu Hoàng Anh] OB-L1 OB03-R3 — pure model of the rules editor: operations × roles from core.meta.entities `access` (G4) and
//   core.roles.matrix; which cell may be marked and why not; one role per save (Q3); the core.roles.update input; outcomes; step-up then retry (R-USER-29, L-270).

/** The five operations of a collection, in the order of the mockup. */
export const OPERATIONS = ['list', 'view', 'create', 'update', 'delete'];

/** Rows of r1: one per operation with the permission it needs (`null` = the operation is not generated). `null` when the collection has no per-operation `access`. */
export function accessRows(entity) {
  const a = entity?.access;
  if (!a) return null;
  return OPERATIONS.map((op) => ({ op, needs: a[op] ?? null }));
}

/** Role columns of r1 from `core.roles.matrix`: active roles; system roles are locked (defined in code). */
export function ruleCols(matrix) {
  return (matrix?.roles ?? []).filter((r) => r.isActive !== false).map((r) => ({
    key: r.key, label: r.label, system: r.type === 'system', admin: !!r.admin, kind: r.kind ?? null, version: r.version ?? null, holders: r.holders ?? 0,
  }));
}

/** One cell: `yes` granted · `no` not granted (deny by default) · `denied` removed by a deny rule · `na` operation not generated. */
export function ruleCell(matrix, needs, roleKey) {
  if (!needs) return { cell: 'na' };
  const c = (matrix?.permissions ?? []).find((p) => p.key === needs)?.cells?.[roleKey];
  if (!c) return { cell: 'no', from: null };
  if (c.deniedBy) return { cell: 'denied', deniedBy: c.deniedBy, from: c.from };
  return c.granted ? { cell: 'yes', from: c.from } : { cell: 'no', from: null };
}

/**
 * Why a cell of `col` for permission `needs` may not be marked, or `null` when it may.
 * `rules` = active rules of the role (core.roles.get), `perms` = the editor's own permissions (an allow rule needs the editor to hold it, server side too).
 */
export function cellLock(locale, { col, needs, cell, rules, perms }) {
  if (!needs || cell.cell === 'na') return { why: tr(locale, 'rr.lock.na') };
  if (col.system) return { why: tr(locale, 'rr.lock.system') };
  if (cell.cell === 'denied') return { why: tr(locale, 'rr.lock.deny', { by: cell.deniedBy }) };
  if (cell.cell === 'yes') {
    if (cell.from === 'base') return { why: tr(locale, 'rr.lock.base') };
    if (!(rules ?? []).some((r) => r.effect === 'allow' && r.permission === needs)) return { why: tr(locale, 'rr.lock.implied') };
    return null;
  }
  if (col.kind === 'restriction') return { why: tr(locale, 'rr.lock.restriction') };
  if (!can(perms, needs)) return { why: tr(locale, 'lock.perm', { p: needs }) };
  return null;
}

/** Toggle a mark: `marks` is `{ [permission]: 'add' | 'remove' }`; a cell already granted is marked `remove`, one not granted `add`; a second click clears it. */
export function toggleMark(marks, needs, cell) {
  const next = { ...marks };
  if (next[needs]) delete next[needs];
  else next[needs] = cell.cell === 'yes' ? 'remove' : 'add';
  return next;
}

/**
 * The core.roles.update input for one role (Q3) and the changes to show in the confirm step (r3).
 * `role` = core.roles.get of the role (version + active rules). Reason 3–500 characters (also the reason of each removed rule).
 * Returns `{ error }` when there is nothing to save or the reason is too short.
 */
export function planChange(locale, entity, role, marks, reason) {
  const perms = Object.keys(marks ?? {});
  if (!perms.length) return { error: tr(locale, 'rr.nothing') };
  const why = String(reason ?? '').trim();
  if (why.length < 3 || why.length > 500) return { error: tr(locale, 'rr.reasonShort') };
  const rows = accessRows(entity) ?? [];
  const opsOf = (p) => rows.filter((r) => r.needs === p).map((r) => r.op);
  const addRules = []; const removeRules = []; const changes = [];
  for (const p of perms.sort()) {
    if (marks[p] === 'add') addRules.push({ permission: p, effect: 'allow' });
    else {
      const rule = (role?.rules ?? []).find((r) => r.effect === 'allow' && r.permission === p);
      if (!rule) return { error: tr(locale, 'rr.lock.implied') };
      removeRules.push({ ruleId: String(rule.id), reason: why });
    }
    changes.push({ permission: p, change: marks[p], ops: opsOf(p) });
  }
  return {
    input: { key: role.key, version: role.version, ...(addRules.length ? { addRules } : {}), ...(removeRules.length ? { removeRules } : {}), reason: why },
    changes,
  };
}

/** `<code> <reason>` of a failed save ⇒ what the screen does. */
const SAVE_OUTCOMES = new Map([['CONFLICT VERSION_STALE', 'stale'], ['FORBIDDEN AUTH_STEP_UP_REQUIRED', 'stepUp']]);
/** What a failed save means for the screen: `stale` (someone else changed the role) · `stepUp` (re-enter password) · `forbidden` · `session` · `error`. */
export function saveOutcome(e) {
  const status = e?.status; const code = e?.code;
  if (status === 401 || code === 'UNAUTHORIZED') return 'session';
  return SAVE_OUTCOMES.get(`${code} ${e?.details?.reason}`) ?? (status === 403 || code === 'FORBIDDEN' ? 'forbidden' : 'error');
}

/**
 * Save one plan through `call(id, input)` — core.roles.update only. When the server asks for a fresh password (AUTH_STEP_UP_REQUIRED, L-270):
 * without `password` ⇒ `{ status: 'needPassword' }` (the sheet shows the password field); with it ⇒ core.auth.step-up, then the same update once more.
 * Returns `{ status: 'saved', role }` or `{ status: <saveOutcome>, error }`.
 */
export async function saveRules(call, plan, { password } = {}) {
  const once = () => call('core.roles.update', plan.input);
  try { return { status: 'saved', role: await once() }; } catch (e) {
    const k = saveOutcome(e);
    if (k !== 'stepUp') return { status: k, error: e };
    if (!password) return { status: 'needPassword', error: e };
    try { await call('core.auth.step-up', { password }); } catch (e2) { const k2 = saveOutcome(e2); return { status: k2 === 'stepUp' ? 'needPassword' : k2, error: e2, wrongPassword: k2 === 'stepUp' }; }
    try { return { status: 'saved', role: await once() }; } catch (e3) { return { status: saveOutcome(e3), error: e3 }; }
  }
}

// [2026-12-29 12:13 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 — p3 Live chip: the user's notification stream read with fetch (EventSource cannot send a Bearer token), resumed with Last-Event-ID.
//   Pure pieces here (parser, state, words, back-off); app.mjs only does the fetch loop.

/** `name: value` of one SSE line (one leading space of the value dropped). */
function sseField(line) {
  const i = line.indexOf(':');
  return i < 0 ? [line, ''] : [line.slice(0, i), line.slice(i + 1).replace(/^ /, '')];
}
function jsonOrText(raw) {
  try { return JSON.parse(raw); } catch { return raw; }
}
/** One frame ⇒ `{ event, id, data }`, or null when it says nothing (comments, retry lines). */
function sseFrame(frame) {
  let event = 'message'; let id = null; const data = [];
  for (const line of frame.split('\n')) {
    if (!line || line.startsWith(':')) continue;
    const [k, v] = sseField(line);
    if (k === 'event') event = v; else if (k === 'id') id = v; else if (k === 'data') data.push(v);
  }
  return data.length || event !== 'message' ? { event, id, data: jsonOrText(data.join('\n')) } : null;
}
/** Parse Server-Sent Events from `text` (may end mid-frame): complete frames ⇒ `events` ({ event, id, data as JSON when it parses }), the unfinished tail ⇒ `rest`. Comments and retry lines are skipped. */
export function parseSse(text) {
  const norm = String(text ?? '').replace(/\r\n?/g, '\n');
  const cut = norm.lastIndexOf('\n\n');
  const done = cut < 0 ? '' : norm.slice(0, cut);
  const rest = cut < 0 ? norm : norm.slice(cut + 2);
  return { events: done.split('\n\n').map(sseFrame).filter(Boolean), rest };
}

/** The chip's first state. */
export const liveStart = () => ({ status: 'connecting', cursor: null, count: 0, last: null, reason: null, reload: false });

const SESSION_END = new Set(['expired', 'revoked', 'inactive']);
const HTTP_STATES = new Map([[200, { status: 'connecting' }], [404, { status: 'off', reason: 'absent' }], [401, { status: 'off', reason: 'session' }], [403, { status: 'off', reason: 'denied' }]]);
/** Frame event ⇒ next chip state. */
const FRAME_STATES = new Map([
  ['ready', (s, x) => ({ ...s, status: 'live', reason: null, cursor: x.data?.cursor ?? s.cursor })],
  ['notification', (s, x) => ({ ...s, count: s.count + 1, last: x.data?.title ?? s.last, cursor: x.id ?? x.data?.id ?? s.cursor })],
  ['reset', (s, x) => ({ ...s, cursor: x.data?.cursor ?? s.cursor, reload: true })],
  ['end', (s, x) => (SESSION_END.has(x.data?.reason) ? { ...s, status: 'off', reason: 'session' } : { ...s, status: 'reconnecting', reason: x.data?.reason ?? 'end' })],
]);
/** Next chip state from one thing that happened: `{ http }` (the stream's answer), a frame `{ event, id, data }`, `{ error }` or `{ closed: true }`. */
export function liveStep(s, x) {
  if (x.http !== undefined) return { ...s, ...(HTTP_STATES.get(x.http) ?? { status: 'reconnecting', reason: `http_${x.http}` }) };
  if (x.error) return { ...s, status: 'reconnecting', reason: 'network' };
  if (x.closed) return s.status === 'off' ? s : { ...s, status: 'reconnecting', reason: 'closed' };
  return FRAME_STATES.get(x.event)?.(s, x) ?? s;
}

/** Words and tone of the chip. */
export function liveChip(locale, s) {
  if (s.status === 'live') return { text: s.count ? tr(locale, 'live.new', { n: s.count }) : tr(locale, 'live.on'), tone: 'success', title: s.last ? tr(locale, 'live.last', { t: s.last }) : tr(locale, 'live.hint') };
  if (s.status === 'connecting') return { text: tr(locale, 'live.connecting'), tone: null, title: tr(locale, 'live.hint') };
  if (s.status === 'reconnecting') return { text: tr(locale, 'live.reconnecting'), tone: 'warning', title: tr(locale, 'live.hint') };
  const why = s.reason === 'absent' ? 'live.absent' : s.reason === 'denied' ? 'live.denied' : 'live.session';
  return { text: tr(locale, 'live.off'), tone: null, title: tr(locale, why) };
}

/** Wait before reconnect attempt `n` (0-based): 1 s, 2 s, 4 s … at most 30 s. */
export const retryDelay = (n) => Math.min(30_000, 1000 * 2 ** n);

/** Headers of the stream request: Bearer of the signed-in person, and Last-Event-ID to resume (no key of any other kind). */
export function streamHeaders(token, cursor) {
  return { authorization: `Bearer ${token}`, accept: 'text/event-stream', ...(cursor ? { 'last-event-id': String(cursor) } : {}) };
}

// ---- p5 · p6 API Playground (docs/ui/CONSOLE-OPS.md) --------------------------------------------------------------------------------------------
// [2026-12-29 03:17 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 — p5 · p6 API Playground: operations come only from the caller's own OpenAPI document (it lists what the
//   caller may call); the request runs with the signed-in session, whose token never reaches a model value, a curl line or the screen; a write is sent only from a
//   ticked confirmation and each send carries a new Idempotency-Key.
const HTTP_METHODS = ['get', 'post', 'put', 'patch', 'delete'];

const paramOf = (p) => ({ name: p.name, in: p.in, required: p.in === 'path' || !!p.required, description: p.description ?? '', schema: p.schema ?? {} });
const actionFacts = (a) => ({ permission: a.permission ?? 'public', effect: a.effect === 'write' ? 'write' : 'read', idempotency: a.idempotency ?? 'none' });
const requestFacts = (op) => ({
  params: (op.parameters ?? []).filter((p) => p.in === 'path' || p.in === 'query').map(paramOf),
  body: op.requestBody?.content?.['application/json']?.schema ?? null, bodyRequired: !!op.requestBody?.required,
});
/** One method of one path ⇒ a playground operation, or null when it is not an action. */
function operationOf(path, method, op) {
  const a = op?.['x-bizcity-action'];
  if (!a?.id) return null;
  return { id: a.id, method: method.toUpperCase(), path, summary: op.summary ?? '', ...actionFacts(a), ...requestFacts(op) };
}
/** Operations of an OpenAPI document (`x-bizcity-action` on each), sorted by action id, filtered by `q` (id, method, path or summary). `total` counts all of them. */
export function playgroundOps(doc, q = '') {
  const all = Object.entries(doc?.paths ?? {}).flatMap(([path, item]) => HTTP_METHODS.map((m) => operationOf(path, m, item?.[m]))).filter(Boolean);
  all.sort((x, y) => x.id.localeCompare(y.id) || x.method.localeCompare(y.method));
  const needle = String(q ?? '').trim().toLowerCase();
  const ops = needle ? all.filter((o) => `${o.id} ${o.method} ${o.path} ${o.summary}`.toLowerCase().includes(needle)) : all;
  return { total: all.length, ops };
}

const firstType = (t) => (Array.isArray(t) ? t.find((x) => x !== 'null') : t);
/** A value the schema itself gives (default, const, first enum), boxed; null when it gives none. */
function givenValue(s) {
  if (s.default !== undefined) return [s.default];
  if (s.const !== undefined) return [s.const];
  return Array.isArray(s.enum) && s.enum.length ? [s.enum[0]] : null;
}
const EMPTY_SAMPLES = new Map([['string', () => ''], ['integer', () => 0], ['number', () => 0], ['boolean', () => false], ['array', () => []], ['object', (s) => (s.properties ? templateObject(s) : {})]]);
function sampleOf(s) {
  if (!s || typeof s !== 'object') return null;
  const given = givenValue(s);
  if (given) return given[0];
  const alt = s.anyOf ?? s.oneOf;
  if (Array.isArray(alt) && alt.length) return sampleOf(alt.find((x) => firstType(x?.type) !== 'null') ?? alt[0]);
  return EMPTY_SAMPLES.get(firstType(s.type))?.(s) ?? null;
}
function templateObject(s) {
  const out = {};
  for (const k of s.required ?? []) if (s.properties?.[k]) out[k] = sampleOf(s.properties[k]);
  return out;
}

/** Fields of a body schema: `required` (in the template) and `optional` (named under it). */
export function bodyFields(schema) {
  const props = Object.keys(schema?.properties ?? {});
  const req = new Set(schema?.required ?? []);
  return { required: props.filter((k) => req.has(k)), optional: props.filter((k) => !req.has(k)) };
}

/** Text of the body box for an operation: its required fields with a sample value each; '' when the operation takes no body. */
export function bodyTemplate(schema) {
  if (!schema) return '';
  return JSON.stringify(firstType(schema.type) === 'object' || schema.properties ? templateObject(schema) : sampleOf(schema) ?? {}, null, 2);
}

/** The relative url of an operation: path values URL-encoded, empty query values left out. */
function urlOf(op, val) {
  const path = op.path.replace(/\{([^}]+)\}/g, (_, n) => encodeURIComponent(val(n)));
  const qs = new URLSearchParams();
  for (const p of op.params) if (p.in === 'query' && val(p.name)) qs.set(p.name, val(p.name));
  return qs.toString() ? `${path}?${qs}` : path;
}
/** The request with the body box read as a JSON object. */
function withBody(locale, request, bodyText, required) {
  const text = String(bodyText ?? '').trim();
  if (!text) return required ? toFix(tr(locale, 'pg.bodyObj')) : toSend(request);
  let body;
  try { body = JSON.parse(text); } catch (e) { return toFix(tr(locale, 'pg.badJson', { m: e.message })); }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return toFix(tr(locale, 'pg.bodyObj'));
  return toSend({ ...request, body });
}
/** `{ error }` for a field to fix, else `{ request: { method, url, body? } }` with a relative url. Path values are URL-encoded; empty query values are left out. */
export function buildRequest(locale, op, values = {}, bodyText = '') {
  const val = (n) => String(values?.[n] ?? '').trim();
  for (const p of op.params) if (p.required && !val(p.name)) return toFix(tr(locale, 'pg.need', { f: p.name }));
  const request = { method: op.method, url: urlOf(op, val) };
  return op.body ? withBody(locale, request, bodyText, op.bodyRequired) : toSend(request);
}

const sq = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;
/** A curl line for `req` against `origin`. The token is always the shell variable $TOKEN; a write gets a new Idempotency-Key from uuidgen on every run. */
export function curlOf(origin, req, effect) {
  const parts = ['curl', '-X', req.method, sq(`${String(origin ?? '').replace(/\/$/, '')}${req.url}`), '-H', '"Authorization: Bearer $TOKEN"', '-H', sq('accept: application/json')];
  if (effect === 'write') parts.push('-H', '"Idempotency-Key: $(uuidgen)"');
  if (req.body !== undefined) parts.push('-H', sq('content-type: application/json'), '--data', sq(JSON.stringify(req.body)));
  return parts.join(' ');
}

/** The write to send from the p6 sheet, or null until it is ticked. `sheet.key` is new for every send. */
export function writeSend(sheet) {
  if (!sheet?.confirmed || !sheet.key || !sheet.request) return null;
  return { ...sheet.request, idempotencyKey: sheet.key };
}

/** Headers of one Playground send: Bearer from the session (never shown), JSON, and the Idempotency-Key of a write. */
export function sendHeaders(token, req) {
  return { ...(token ? { authorization: `Bearer ${token}` } : {}), accept: 'application/json', ...(req.body !== undefined ? { 'content-type': 'application/json' } : {}),
    ...(req.idempotencyKey ? { 'idempotency-key': req.idempotencyKey } : {}) };
}

/** Response text for the screen: pretty JSON when it parses, cut at `max` characters. */
export function prettyBody(locale, text, max = 20_000) {
  let out = String(text ?? '');
  try { out = JSON.stringify(JSON.parse(out), null, 2); } catch { /* not JSON: shown as is */ }
  return out.length > max ? `${out.slice(0, max)}\n${tr(locale, 'pg.truncated', { n: max })}` : out;
}

// ---- p4 Logs (docs/ui/CONSOLE-OPS.md) ----------------------------------------------------------------------------------------------------------
// [2026-12-29 03:27 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 — p4 Logs: recent requests from the inspector (core.inspect.traces / trace / links / pack), the sampling flag (core.inspect.sample, Q8)
//   and one evidence record by id (core.evidence.get). Read-only except the sample flag, which is sent only from a ticked sheet with its own Idempotency-Key.

/** Rows of the request table from core.inspect.traces `traces` (newest first, as the core gives them). */
export function logRows(locale, traces) {
  return (traces ?? []).map((t) => {
    const errors = Number(t.errors ?? 0); const rejected = Number(t.rejected ?? 0);
    const result = errors ? { text: tr(locale, 'log.error', { n: errors }), tone: 'danger' } : rejected ? { text: tr(locale, 'log.rejected', { n: rejected }), tone: 'warning' } : { text: tr(locale, 'log.ok'), tone: null };
    return { traceId: String(t.traceId), startedAt: t.startedAt ?? null, request: String(t.root ?? '—'), ms: Number(t.durationMs ?? 0), sql: Number(t.sqlCount ?? 0), sqlMs: Number(t.sqlMs ?? 0), result };
  });
}

/** The inspector mode line: dev · sampled without a flag · sampled with a live flag (rate in %, until as HH:MM from `fmtTime`). `null` when the inspector is off. */
export function modeText(locale, data, now = Date.now(), fmtTime = (ms) => new Date(ms).toISOString().slice(11, 16)) {
  if (!data?.enabled) return null;
  if (data.mode !== 'sampled') return tr(locale, 'log.mode.dev');
  const f = data.sampling;
  if (!f || !(f.until > now)) return tr(locale, 'log.mode.sampled');
  return tr(locale, 'log.mode.on', { r: Math.round(f.rate * 1000) / 10, t: fmtTime(f.until) });
}

/** What the sampling button shows (Q8): `{ action: 'start' | 'stop' }` usable, or `{ action, lock: { why, how } }`. Null when the inspector is off. */
export function sampleControl(locale, data, routes, perms, now = Date.now()) {
  if (!data?.enabled) return null;
  const active = data.mode === 'sampled' && data.sampling && data.sampling.until > now;
  const action = active ? 'stop' : 'start';
  const avail = can(perms, 'devtools:write') ? opsAvailability(routes, perms, 'core.inspect.sample', 'devtools:write') : 'denied';
  if (avail === 'denied') return { action, lock: lockReason(locale, perms, 'devtools:write') };
  if (avail === 'absent') return { action, lock: { why: tr(locale, 'ops.notMounted'), how: tr(locale, 'log.sampleHow') } };
  if (data.mode !== 'sampled') return { action, lock: { why: tr(locale, 'log.sampleDev'), how: tr(locale, 'log.offHint') } };
  return { action };
}

/** The sample write from its sheet, or null until ticked: start = 5 % for 15 minutes (Q8), stop = off. */
export function sampleRequest(sheet) {
  if (!sheet?.confirmed || !sheet.key || (sheet.action !== 'start' && sheet.action !== 'stop')) return null;
  return { action: 'core.inspect.sample', input: sheet.action === 'stop' ? { off: true } : { rate: 0.05, minutes: 15 }, idempotencyKey: sheet.key };
}

/** The evidence id typed in the box: `{ id }` or `{ error }`. */
export function evidenceId(locale, text) {
  const v = String(text ?? '').trim();
  return /^\d{1,19}$/.test(v) ? { id: v } : { error: tr(locale, 'ev.badId') };
}

/** How the hash check of one evidence record reads: valid · broken · not linked · before the chain. */
export function evidenceVerdict(locale, ev) {
  const v = ev?.verify ?? {};
  if (v.hashValid === null || v.hashValid === undefined) return { text: tr(locale, 'ev.legacy'), tone: null };
  if (!v.hashValid) return { text: tr(locale, 'ev.broken'), tone: 'danger' };
  if (v.linked === false) return { text: tr(locale, 'ev.unlinked'), tone: 'warning' };
  return { text: tr(locale, 'ev.valid'), tone: 'success' };
}

// [2026-12-30 08:26 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 G7 — p4b evidence list: filters (URL ⇄ call input) and rows. The server checks everything again (core.evidence.list).
const EV_FILTERS = ['action', 'actor', 'ok', 'from', 'to'];
const EV_TIME = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2})?)?$/;
function evidenceFiltersOf(u) {
  const out = {};
  const action = (u.get('action') ?? '').trim(); if (action && action.length <= 120) out.action = action;
  const actor = (u.get('actor') ?? '').trim(); if (actor && actor.length <= 200) out.actor = actor;
  const ok = u.get('ok'); if (ok === 'true' || ok === 'false') out.ok = ok;
  for (const k of ['from', 'to']) { const v = u.get(k) ?? ''; if (EV_TIME.test(v)) out[k] = v; }
  return out;
}
/** The filters of a route, only those set. */
export function evidenceFilters(route) {
  return Object.fromEntries(EV_FILTERS.filter((k) => route?.[k]).map((k) => [k, route[k]]));
}
/** core.evidence.list input from the route's filters: times typed in the browser's zone become ISO instants. `{ input }` or `{ error }` (from not before to). */
export function evidenceListInput(locale, route, cursor) {
  const f = evidenceFilters(route);
  const iso = (v) => new Date(v.length === 10 ? `${v}T00:00` : v).toISOString();
  const input = { ...(f.action ? { action: f.action } : {}), ...(f.actor ? { actor: f.actor } : {}), ...(f.ok ? { ok: f.ok } : {}),
    ...(f.from ? { from: iso(f.from) } : {}), ...(f.to ? { to: iso(f.to) } : {}), ...(cursor ? { cursor } : {}) };
  if (input.from && input.to && Date.parse(input.from) >= Date.parse(input.to)) return { error: tr(locale, 'evl.fromTo') };
  return { input };
}
// [2026-12-30 08:28 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 G7 — the actor of an evidence record as written: `actor.id` already carries its kind (`user:4`), so it is not prefixed twice
// [2026-12-30 11:26 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 G7 — hint and comment name no key kind (the console code guard bans key words); the kind still comes from the record
/** Who did it: `user:4`, `user:4 via app:x`. */
export function actorText(a) {
  if (!a) return '—';
  const id = String(a.id ?? '');
  return `${id.startsWith(`${a.kind}:`) || !a.kind ? id : `${a.kind}:${id}`}${a.via ? ` via ${a.via}` : ''}`;
}
/** Rows of core.evidence.list for the table. */
export function evidenceListRows(items) {
  return (items ?? []).map((x) => ({ key: x.id, id: x.id, seq: x.chain?.seq ?? x.id, at: x.at,
    actor: actorText(x.actor), action: x.action,
    object: `${x.object.type}${x.object.id ? ` ${x.object.id}` : ''}`, ok: x.result.ok, code: x.result.ok ? 'ok' : (x.result.code ?? 'error') }));
}

/** Root status and the action blocks of one trace (core.inspect.trace), for the detail card. */
export function traceFacts(d) {
  const spans = d?.spans ?? [];
  const root = spans.find((x) => !x.parentSpanId) ?? spans[0];
  const st = root?.attributes?.['http.response.status_code'];
  return { status: typeof st === 'number' ? st : null, actions: (d?.actions ?? []).map((a) => ({ action: a.action, outcome: a.outcome, code: a.code ?? null, ms: a.durationMs })),
    spans: spans.length, sql: d?.sqlCount ?? 0, ms: d?.durationMs ?? 0 };
}

// [2026-12-30 12:51 AM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 G4 — p1 Files: pure helpers (sizes, the record form, the three sheets). Reads go through core.files.targets / core.files.list; writes are the
//   existing upload and revoke routes and the core.files.link read. The server checks everything again.
const UNITS = ['B', 'KB', 'MB', 'GB'];
/** Size in bytes ⇒ "184 KB" (1024 steps); the number itself goes through the caller's formatter `fmt`. */
export function sizeText(bytes, fmt = (n) => String(n)) {
  let v = Number(bytes) || 0; let i = 0;
  while (v >= 1024 && i < UNITS.length - 1) { v /= 1024; i += 1; }
  return `${fmt(i === 0 ? v : Math.round(v * 10) / 10)} ${UNITS[i]}`;
}

/** The record form: `{ route }` to open, or `{ error }`. */
export function filesOpen(locale, target, id) {
  const t = String(target ?? '').trim(); const i = String(id ?? '').trim();
  if (!FILE_TARGET.test(t) || !FILE_RECORD.test(i)) return { error: tr(locale, 'fil.badRecord') };
  return { route: { page: 'files', target: t, id: i } };
}

/** An upload refusal in words, from the core's error (code + details). Other errors keep their own message. */
export function uploadError(locale, err, fmt) {
  const code = err?.code; const d = err?.details ?? {};
  if (code === 'FILE_TOO_LARGE') return tr(locale, 'fil.err.FILE_TOO_LARGE', { m: sizeText(d.maxBytes, fmt) });
  if (code === 'FILE_TYPE_NOT_ALLOWED') return tr(locale, 'fil.err.FILE_TYPE_NOT_ALLOWED', { d: d.detected ?? '—' });
  if (code === 'FILE_QUOTA_EXCEEDED') return tr(locale, 'fil.err.FILE_QUOTA_EXCEEDED', { u: sizeText(d.usedBytes, fmt), q: sizeText(d.quotaBytes, fmt) });
  return err?.message ?? String(err);
}

/** Link lifetimes the sheet offers (seconds), within the core's 30 … 3600. */
export const LINK_TTLS = [30, 300, 900];
/** The core.files.link read from its sheet. */
export function linkRequest(sheet) {
  if (!sheet?.attachmentId || !LINK_TTLS.includes(Number(sheet.ttlSec))) return null;
  return { action: 'core.files.link', input: { attachmentId: String(sheet.attachmentId), ttlSec: Number(sheet.ttlSec), inline: !!sheet.inline } };
}
/** The revoke write from its sheet, or null until ticked. */
export function revokeRequest(sheet) {
  if (!sheet?.confirmed || !sheet.attachmentId) return null;
  return { method: 'POST', path: '/api/v1/files/link/revoke', body: { attachmentId: String(sheet.attachmentId) } };
}

// [2026-12-30 07:09 PM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-09 m1–m5 — m1 form ⇄ spec, the code preview, call outcomes (step-up, dev only, stale plan, refused file), plan rows.
export const FIELD_KINDS = ['text', 'code', 'number', 'money', 'bool', 'enum', 'date', 'ref'];
export const blankField = () => ({ name: '', kind: 'text', label: '', required: true, search: false, def: '', values: '', to: '' });
export const blankForm = () => ({ key: '', label: '', archive: true, fields: [blankField()], read: 'documents:read', write: 'documents:write' });
/** Table of a key: `.` and `-` become `_` (`hello.note` ⇒ `hello_note`), as the server derives it. */
export const tableOfKey = (key) => String(key ?? '').replace(/[.-]/g, '_');

/** m1 form of an existing collection (core.meta.entities), to add or widen fields (Q4). Unknown kinds become text. */
export function formFromEntity(e) {
  const fields = (e?.fields ?? []).map((f) => ({ name: f.name, kind: FIELD_KINDS.includes(f.kind) ? f.kind : 'text', label: f.label ?? f.name, required: !!f.required, search: !!f.search,
    def: f.default === undefined || f.default === null ? '' : String(f.default), values: (f.values ?? []).join(', '), to: f.to ?? '' }));
  return { key: e?.key ?? '', label: e?.label ?? '', archive: e?.lifecycle === 'archive' || !!e?.actions?.archive, fields: fields.length ? fields : [blankField()],
    read: e?.permissions?.read ?? 'documents:read', write: e?.permissions?.write ?? '' };
}

/** Why a field name cannot be used, as `[message key, values]`; null when it can. */
function nameProblem(name, seen) {
  if (!MIG_NAME.test(name)) return ['mig.e.name'];
  if (MIG_RESERVED.has(name)) return ['mig.e.reserved', { n: name }];
  return seen.has(name) ? ['mig.e.dup', { n: name }] : null;
}
function withDefault(f, out, fail) {
  const d = trimmed(f.def);
  if (d === '') return;
  if (f.kind !== 'number' && f.kind !== 'money') { out.default = f.kind === 'bool' ? d === 'true' : d; return; }
  const n = Number(d);
  if (Number.isFinite(n)) out.default = n; else fail('def', 'mig.e.default');
}
/** What an enum or a ref field must also say. */
function withTarget(f, out, fail) {
  if (f.kind === 'enum') {
    const v = String(f.values ?? '').split(',').map((x) => x.trim()).filter(Boolean);
    if (v.length) out.values = v; else fail('values', 'mig.e.values');
  }
  if (f.kind !== 'ref') return;
  const to = trimmed(f.to);
  if (MIG_KEY.test(to)) out.to = to; else fail('to', 'mig.e.to');
}
function fieldSpec(f, name, fail) {
  const out = { name, kind: f.kind, label: trimmed(f.label) || name };
  if (!f.required) out.optional = true;
  if (f.search) out.search = true;
  withDefault(f, out, fail);
  withTarget(f, out, fail);
  return out;
}
function fieldsSpec(list, errors, say) {
  const seen = new Set();
  return list.map((f, i) => {
    const fail = (part, key, vars) => { errors[`fields.${i}.${part}`] = say(key, vars); };
    const name = trimmed(f.name);
    const problem = nameProblem(name, seen);
    if (problem) fail('name', ...problem);
    seen.add(name);
    return fieldSpec(f, name, fail);
  });
}
function permissionErrors(archive, { read, write }, errors, say) {
  if (!MIG_PERM.test(read)) errors.read = say('mig.e.perm');
  if (write && !MIG_PERM.test(write)) errors.write = say('mig.e.perm');
  if (archive && !write) errors.write = say('mig.e.archiveWrite');
}
/** Form ⇒ the JSON core.migrations.draft takes, or the errors by field path (`key`, `fields.0.name`, …). The server checks again. */
export function specOf(locale, form) {
  const errors = {}; const say = (k, v) => tr(locale, k, v);
  const key = trimmed(form.key); const label = trimmed(form.label);
  if (!MIG_KEY.test(key)) errors.key = say('mig.e.key');
  if (!label) errors.label = say('mig.e.label');
  if (!form.fields?.length) errors.fields = say('mig.e.fields');
  const fields = fieldsSpec(form.fields ?? [], errors, say);
  const read = trimmed(form.read); const write = trimmed(form.write);
  permissionErrors(form.archive, { read, write }, errors, say);
  if (Object.keys(errors).length) return { spec: null, errors };
  return { spec: { key, label, ...(form.archive ? { lifecycle: 'archive' } : {}), fields, permissions: { read, ...(write ? { write } : {}) } }, errors: {} };
}

/** One field of the preview, keys in the order the server writes them. */
const previewField = (f) => ({
  kind: f.kind, label: f.label, ...(f.kind === 'code' ? { sort: true, search: true } : {}), ...(f.optional ? { optional: true } : {}), ...(f.search ? { search: true } : {}),
  ...(f.default !== undefined ? { default: f.default } : {}), ...(f.values ? { values: f.values } : {}), ...(f.to ? { to: f.to } : {}),
});
function previewAccess({ permissions: { read, write }, lifecycle }) {
  const writes = write ? { create: write, update: write, ...(lifecycle ? { delete: write } : {}) } : {};
  return { list: read, view: read, ...writes };
}
/** The defineCollection(...) the server will write for a spec (same JSON as its collectionModuleText); a preview — the draft returns the exact text. */
export function previewCode(spec) {
  if (!spec) return '';
  const fields = Object.fromEntries(spec.fields.map((f) => [f.name, previewField(f)]));
  const input = { key: spec.key, label: spec.label, class: 'record', storage: { table: tableOfKey(spec.key) }, fields, ...(spec.lifecycle ? { lifecycle: spec.lifecycle } : {}), access: previewAccess(spec) };
  return `export default defineCollection(${JSON.stringify(input, null, 2)});`;
}

const MIG_OUTCOMES = new Map([
  ['FORBIDDEN AUTH_STEP_UP_REQUIRED', 'stepUp'], ['FORBIDDEN MIGRATION_CONSOLE_DEV_ONLY', 'devOnly'], ['CONFLICT MIGRATION_PLAN_STALE', 'stale'],
  ['CONFLICT MIGRATION_DESTRUCTIVE_UNREVIEWED', 'refused'], ['CONFLICT MIGRATION_PENDING', 'pending'], ['CONFLICT MIGRATION_DRAFT_WAITING', 'waiting'],
]);
const MIG_CODES = new Map([['NOT_READY', 'notReady'], ['VALIDATION_ERROR', 'validation']]);
/** What a failed migration call means for the screen. */
export function migOutcome(e) {
  return MIG_OUTCOMES.get(`${e?.code} ${e?.details?.reason}`) ?? MIG_CODES.get(e?.code) ?? 'error';
}

/** One migration write through `call`; the password goes inline as confirmPassword (step-up). No password and the server asks ⇒ needPassword. */
export async function migCall(call, id, input, password) {
  try { return { status: 'ok', data: await call(id, { ...input, ...(password ? { confirmPassword: password } : {}) }) }; }
  catch (e) { const k = migOutcome(e); return k === 'stepUp' ? { status: 'needPassword', wrong: !!password, error: e } : { status: k, error: e }; }
}

const MIG_SENTENCES = new Map([
  ['stale', (locale) => tr(locale, 'mig.stale')],
  ['refused', (locale, d) => tr(locale, 'mig.refused', { f: (d.files ?? []).join(', ') })],
  ['pending', (locale, d) => tr(locale, 'mig.pendingFirst', { f: (d.pending ?? []).join(', ') })],
  ['waiting', (locale) => tr(locale, 'mig.draftWaiting')],
  ['devOnly', (locale, d) => tr(locale, 'mig.devOnly', { r: d.remedy ?? 'bizcity migrate apply' })],
]);
/** The sentence an outcome shows in the sheet (with its code via the error box). */
export function migMessage(locale, out) {
  if (out.status === 'needPassword' && out.wrong) return tr(locale, 'mig.wrongPassword');
  const say = MIG_SENTENCES.get(out.status);
  return say ? say(locale, out.error?.details ?? {}) : out.error?.message ?? '';
}

/** m2 rows of core.migrations.plan: verdict, statements, what to do. */
export function planRows(locale, plan) {
  return (plan?.pending ?? []).map((p) => ({ file: p.file, verdict: p.verdict, source: p.source,
    statements: (p.statements ?? []).map((x) => `:${x.line} ${x.text}`),
    todo: p.verdict === 'reviewed' ? tr(locale, 'mig.todo.reviewed', { r: p.reason ?? '' }) : tr(locale, `mig.todo.${p.verdict}`) }));
}
export const verdictTone = (v) => (v === 'refused' ? 'danger' : v === 'reviewed' ? 'success' : v === 'pending' ? 'info' : undefined);
/** The table a waiting draft creates or changes (`0007_draft_support_feedback.sql.draft` ⇒ `support_feedback`). */
export const draftTable = (file) => /^\d{4}_draft_(.+)\.sql\.draft$/.exec(file ?? '')?.[1] ?? null;
