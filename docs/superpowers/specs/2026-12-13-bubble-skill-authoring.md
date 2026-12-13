# Personal skill authoring in Orbit

V2 users can explicitly attach the unsaved name, description and Markdown in the skill editor to the shared docked assistant. Show a removable chip and clear the attachment on exit or conversation change. No second chat. On phones the user can return to the editor from the overlay.

Streaming turns optionally carry a bounded skillContext with a client revision. Treat this private turn input as untrusted data. A read-only propose_skill tool returns validated text fields. The server echoes the revision separately from model output. Completed proposals appear as skillDraft cards, including in history. Outside the editor open a new unsaved copy. Inside it apply only to the matching revision, offer a comparison and undo, preserve enabled and original version. Late results cannot replace manual edits. Invalid output, interrupted turns and unrelated chat never save skills.

Saving still requires the existing explicit editor action and ownership, quota and version checks. No new permissions, automatic persistence to the skill catalog, general page scraping or independent agent.
