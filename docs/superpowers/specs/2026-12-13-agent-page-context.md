# Shared agent page context

Register the current V2 page as a source of structured data and optional proposal handlers. Only an explicit attachment sends pageContext on a new turn. The bubble displays its label and can remove it. Changing entity, route, session or conversation clears the attachment. A task dialog yields to the bubble while attached and returns when detached. Calendar week/month and the selected dashboard project expose only dates or IDs. Timeline has no bounded visible range and is excluded.

The first editor action is skill drafting. Preserve review, undo, explicit save, revision checks and persisted draft cards. Ignore obsolete and repeated responses. A strict server union accepts known context variants and normalizes legacy skillContext for replay. Reject invalid identifiers, ranges, unknown properties and ambiguous contexts. References are untrusted hints for existing scoped tools and confer no write authority. No additional chat or database permissions.

## Extending the registry

Use `usePageBinding` on the owning surface. Supply a stable entity key, a display label and a flat, typed data object. Pass null while a child dialog owns the assistant. An offer exposes the attachment in the bubble. A page button may instead call the returned attach function. Only the data and server-validated revision cross the network. Labels and callbacks stay on the client.

If a page supports local changes, return a validated proposal with its original revision and a local apply callback. The registry checks the sent revision against the mounted page and consumes it once. Only the skill editor currently accepts local proposals. Project, task and calendar references rely on existing tool authorization and do not grant editing capabilities.

When adding a new data shape, extend PageData and pageContextSchema together and cover invalid values, context changes and the outgoing turn in tests. Deploy backend support before frontend. Existing skillContext records remain readable without migrating stored conversations.
