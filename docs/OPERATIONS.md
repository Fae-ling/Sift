# Sift: running cost, updates and backups

The parts of the app that concern money and data safety.

## Running cost

Everything measurable runs locally. The only paid part is the optional advice from
the Claude API, which needs your own key (Settings). A story request sends small
thumbnails of your picks. Reading a whole shoot (Cull with Claude) sends one to three
small thumbnails per moment: by the app's own estimate, about 600 frames cost roughly
$2 on the default model (Opus), $1 on Sonnet and 5 cents on Haiku. Each button shows
an estimate before and the actual cost after, and the model is chosen in Settings.
The briefing that opens every batch of a read (your brief, story plan and what the app has
learned) is frozen for the run and sent with prompt caching, so after the first batch the
API re-reads it at a tenth of the input price. The actual cost shown already counts this;
the estimate does not, so the real figure can come in lower.
With no key, everything else still works.

## Claude connection

*Let Claude use Sift* (Settings) runs a small server inside Sift on `127.0.0.1` only, with a
fresh random token written to `claude-link.json` in the data folder each time Sift starts
(it is left out of backups). Claude starts a bridge, `out/main/mcp.js`, on Sift's own
executable (`ELECTRON_RUN_AS_NODE=1`); it speaks the Model Context Protocol over stdio and
passes each tool call to the open app. *Add to the Claude desktop app* adds a `sift` entry
under `mcpServers` in `%APPDATA%\Claude\claude_desktop_config.json` (and in the Microsoft
Store install's own copy, if there is one), keeping the previous file as
`claude_desktop_config.json.before-sift`. Quit Claude fully and open it again afterwards.
*Copy the setup for other apps* gives the same entry for Claude Code or other MCP clients.

The tools: `list_shoots`, `shoot_overview`, `list_frames`, `view_frames` (thumbnails, or
previews scaled to 1568 px) and `propose`. Claude can also start work in the window, as the
photographer could with the same buttons: `open_shoot`, `import_folder` (a new shoot in one of
your styles, or more photos into an existing one; it runs in the background), `reestimate`
(the trust check against your decisions, with missed moments and doubted picks) and
`progress`. None of these runs while an import is under way.

Claude sees what the app knows, not only the overall score: for each frame the taste
model's own figure (`learned`, with the measurements behind it) beside the built-in rules'
(`rules`), the key people in it, its emotion and gesture, what it brings and what is against
it, and whether it belongs to a must-have chapter; for the shoot, its story plan and where
Match colour stands. `photographer_taste` gives the taste model's self-check (how often it
ranks your keeper first on held-back bursts, and how much say it has) and the same briefing
the editor's read gets. Claude can see Match colour and Ultrafast cull but not run them,
since both write. A decision you make on a burst shown without a suggestion, while Claude's
proposal was showing on it, no longer counts as unprompted.

Claude's proposals stay on the frame after you decide, so Sift can count how often Claude
was right (Workshop, Your eye, *Scorecard*) and the taste model can learn how much to lean
on them. Accepted proposals and proposals made after you had decided are not counted.
`photographer_taste` gives Claude the scorecard and the frames where you overruled it.

For the brief and the evening's work: `set_brief` fills the brief from a sentence or two,
`check_brief` measures the picks against the target count and the must-have chapters,
`propose` can mark a frame *unsure* (filter *Claude was unsure*, badge C?), and `add_note`
leaves a note shown under *Claude's notes* in Cull. An overnight cull is one request to
Claude: import, wait, propose scene by scene, check the brief, leave a note. `hand_off`
writes the Lightroom ratings and labels, the same as the Hand off page, but only after Sift
asks on screen and you press *Allow*. Scores exist only while the shoot is open in
Sift; otherwise Claude sees the stored suggestions and decisions without them. Proposals to
the open shoot go through the window, so they never overwrite unsaved work; proposals to a
closed shoot are written to its project file. Claude never sets a decision, rating or
sidecar. Previews it looks at are sent to Anthropic as part of your Claude conversation,
under your Claude plan rather than your API key.

## Updating without losing anything

Everything Sift learns and every project live in `%APPDATA%\Sift`, never in the
folder the program is installed in. (Sift was called Atelier until version 0.2.12;
on first start it moves `%APPDATA%\Atelier` to the new name, so nothing is lost.) Installing a newer version over the old one
(or uninstalling) leaves that folder alone.

Every build is published as a GitHub release (`Sift-Setup-0.2.N.exe`). In the app,
Settings → Updates either finds it for you (add a fine-grained GitHub token with
*Contents: read-only* on this repository once) or installs one you downloaded
(*Install from a file*). Before installing, it copies your data into
`%APPDATA%\Sift\backups`. Settings → Your data also backs everything up to a
folder of your choice and restores it.

Backups are also made automatically, at most once a day and only when something
has changed, into the same `backups` folder. They do not pile up: the newest of each
of the last 7 days stays, then the newest of each of the 4 weeks after that.
The copies made before an update (newest 3) and before a restore (newest 2) are
trimmed the same way, so the folder stays at roughly a dozen copies of the data
(never the preview caches). A file that has not changed since the previous backup
is not copied again but linked to the earlier copy, so repeated backups of a big
shoot take space only for what changed (the first one holds everything). Backups you save to a folder of your own are yours to
manage.
