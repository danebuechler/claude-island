# Claude Island

A GNOME Shell 50 extension that turns the whole top bar into a little pixel-art
world for [Claude Code](https://claude.com/claude-code): an orange robot and its
lavender girlfriend live in a meadow behind your top bar buttons, go to work in
their mountain home while Claude is working, sing along to your music, and a
little mailman robot delivers your notifications.

Everything already in the top bar (clock, indicators, quick settings, other
extensions) stays exactly where it is and keeps working; the scene is drawn
behind it.

## Features

- **The meadow.** Pixel grass, flowers and stars across the whole bar. The two
  robots frolic: running, resting, smelling flowers, hugging, chasing and
  waving.
- **Claude status.** Claude Code hooks write `~/.cache/claude-status`
  (`idle`, `working`, `waiting`, `done`). When Claude starts working the robots
  jump, dig into the ground, tunnel to the mountain and pop up inside, leaving
  fading footprints. He types at his desk; she cooks and brings him food and
  water. An amber "!" appears when Claude needs approval. When the work is
  done they tunnel back out.
- **Quick-ask panel.** Click any empty part of the bar to open a panel that
  runs `claude -p` with a choice of model (Opus, Sonnet, Haiku) and effort
  (low, medium, high), an optional "continue conversation" mode and plan usage
  (5-hour session and week).
- **Approvals.** When any Claude Code session asks for permission, the
  dropdown shows the full command or change with Allow, Deny, Always (saves
  the same rule as the terminal's "don't ask again") and In terminal. The
  terminal asks at the same time; whichever you answer first wins. If Claude
  Island isn't running, the hook steps aside at once and the terminal asks
  as usual.
- **Claude's questions.** When Claude asks you something (AskUserQuestion),
  the dropdown shows up to 4 questions with their choices (single or
  multiple), an "Other" answer you can type, Send, Skip and Reply in
  terminal.
- **Live sessions.** For each Claude Code session active in the last 30
  minutes: its latest prompt, the steps it is taking (files read, commands
  run, searches) and the files it edited with +N −M. Tap a file to see the
  diff. Read from Claude Code's own transcripts, only while the dropdown is
  open.
- **Shelf and file drop.** Drag files from any app toward the top of the
  screen: a drop zone appears under the bar with Hold (keep them on the
  shelf) and Ask Claude (also attach them to a question and open the
  dropdown). From the shelf you can open a file, copy it (then Ctrl+V pastes
  it into Files, a chat or an email), show it in Files, or attach it to a
  question; Claude gets read access to attached files' folders for that
  question only (`--add-dir`). The shelf keeps paths only.
- **Phone app (Android).** A companion app for Android 12 and later
  (`android/`): your sessions with their steps and diffs, approvals and
  Claude's questions (also as notifications with Allow / Deny), plan usage,
  last week's numbers, a chat with Claude, a "Your team" home-screen
  widget and long-press shortcuts. Light, dark or your phone's own colours,
  accent and robot colours of your choice. It reaches this computer from
  anywhere through a Cloudflare quick tunnel run by the phone bridge
  (`bridge/`), paired once with a QR code from the dropdown's Phone tab.
- **Clipboard history.** The last 5 things you copied (text, pictures or
  files) since the computer started; click one to copy it again. Copies
  that password managers mark as secret are skipped.
- **Music.** Media controls in the panel (MPRIS), with Spotify album covers.
  When music plays the robots sing on the free space left of the clock. At
  work they keep singing.
- **Mail.** A mailbox stands right of the workspace dots. When a notification
  arrives, a mailman robot drives over from the left in his mail truck, hops
  out, posts it in the mailbox and drives off. While anything is unread, a
  little blue flag with a soft glow is up on the mailbox's side. Click the
  mailbox to see all unread notifications: click one to open it, × to
  dismiss it, or Clear all. Instagram messages from Emma are delivered first
  and pinned to the top. The mailman follows GNOME's own banner rules (Do Not
  Disturb, per-app banner settings); the mailbox lists the same notifications
  as GNOME's notification list.
- **Light on CPU.** Static scenery is drawn once; sprites move by actor
  translation; one timer per scene runs only while something moves.

## Install

```sh
gnome-extensions pack --force \
  --extra-source=island.js --extra-source=robot.js --extra-source=scene.js \
  --extra-source=banner.js --extra-source=status.js \
  --extra-source=panel.js --extra-source=ask.js --extra-source=media.js \
  --extra-source=usage.js --extra-source=mail.js --extra-source=mailbox.js \
  --extra-source=approvals.js --extra-source=question.js \
  --extra-source=sessions.js --extra-source=shelf.js --extra-source=drop-helper.js \
  --extra-source=clipboard.js --extra-source=phone.js --extra-source=bridge \
  --extra-source=permission-hook.sh --extra-source=LICENSE \
  --schema=schemas/org.gnome.shell.extensions.claude-island.gschema.xml .
gnome-extensions install --force claude-island@danebuechler.shell-extension.zip
glib-compile-schemas ~/.local/share/gnome-shell/extensions/claude-island@danebuechler/schemas
```

Log out and back in (Wayland), then `gnome-extensions enable claude-island@danebuechler`.

### Claude Code hooks (for the robots' working state)

```sh
mkdir -p ~/.claude/hooks
install -m 755 hooks/claude-island-status.sh ~/.claude/hooks/
install -m 755 permission-hook.sh ~/.claude/hooks/claude-island-permission.sh
```

Then merge the `hooks` block from [`hooks/hooks.json`](hooks/hooks.json) into
`~/.claude/settings.json` (back the file up first).

### Phone app

1. Install `cloudflared` (Cloudflare's tunnel program) to `~/.local/bin`:
   download `cloudflared-linux-amd64` from
   https://github.com/cloudflare/cloudflared/releases, check its SHA-256
   against the release notes, `install -m 755` it as
   `~/.local/bin/cloudflared`.
2. Install the bridge service (the extension must be installed first):
   ```sh
   mkdir -p ~/.config/systemd/user
   cp bridge/claude-island-bridge.service ~/.config/systemd/user/
   systemctl --user daemon-reload
   ```
   Then turn it on from the dropdown: Phone → Turn on.
3. Install the app on the phone (`android/app/build/outputs/apk/release/app-release.apk`,
   build it with `cd android && ./gradlew assembleRelease`; the signing key
   is read from `~/.config/claude-island/android-signing.properties`).
4. In the dropdown, Phone → Pair a phone, and scan the code with the phone's
   camera.

A quick tunnel's address changes when the bridge restarts it (for example
after a reboot); pair again then.

## Uninstall

```sh
gnome-extensions uninstall claude-island@danebuechler
systemctl --user disable --now claude-island-bridge.service; rm -f ~/.config/systemd/user/claude-island-bridge.service
rm ~/.claude/hooks/claude-island-status.sh ~/.claude/hooks/claude-island-permission.sh
rm -rf ~/.cache/claude-status ~/.cache/claude-island ~/.local/share/claude-island /tmp/claude-island-$(id -u)
rm -f ~/.config/claude-island/bridge.json   # paired phones
dconf reset -f /org/gnome/shell/extensions/claude-island/
```

Remove the hook entries that run `claude-island-status.sh` and
`claude-island-permission.sh` from `~/.claude/settings.json`.

## Privacy and security

- **Network:** the extension contacts only `api.anthropic.com` (plan usage,
  using Claude Code's own sign-in token, which is never logged or stored)
  and Spotify's image servers
  (`*.scdn.co`, `*.spotifycdn.com`) for album covers. Covers from any other
  address are ignored.
- **Caches** (`~/.cache/claude-island`, `~/.local/share/claude-island`) are
  created private (`0700`) and hold only usage percentages, covers and the
  panel's Claude conversations.
- **Notifications** are read from GNOME Shell's own list while the extension
  runs. Their text is shown in the mailbox card only; it is
  never stored or sent anywhere. Like the rest of the extension, the mailman
  is off on the lock screen.
- **Approvals:** requests wait in a private folder
  (`$XDG_RUNTIME_DIR/claude-island/permissions`, `0700`, RAM only). The
  approval card always shows the full command or file content. Blank-line padding is made visible, and anything
  too long to review (over 1,500 characters or 30 lines) can only be denied.
  The approval hook receives its folder on the command line, not through the
  environment, so tools Claude runs don't inherit it. Panel requests left
  unanswered for 5 minutes are denied; terminal sessions fall back to the
  terminal's own prompt after 15 minutes.
- **File drop:** GNOME Shell can't receive dropped files on Wayland, so
  while a drag is going on a small GTK window (`drop-helper.js`, run with
  `gjs`) is shown under the bar to receive the drop. It starts with the first
  drag, only reports the dropped files' paths, never reads them, and quits
  after 2 minutes without a drag.
- **Clipboard history:** kept in `/tmp/claude-island-<uid>` (`0700`,
  files `0600`). `/tmp` is in memory on Ubuntu and emptied at every restart.
  Copies marked secret by password managers (`x-kde-passwordManagerHint`)
  are never kept; anything else you copy is, so use Clear after copying a
  password from somewhere that doesn't mark it. Turn it off with
  `gsettings --schemadir ~/.local/share/gnome-shell/extensions/claude-island@danebuechler/schemas set org.gnome.shell.extensions.claude-island clipboard-history false`.
- **Phone bridge:** listens on 127.0.0.1 only. The Cloudflare tunnel is
  open only while a phone is paired or a pairing code is showing. Every
  request needs the phone's 256-bit token (stored hashed, `0600`);
  pairing codes are 256-bit, single-use and expire after 10 minutes; 20
  failed tries a minute from one address lock that address out. Unpair a
  phone from the Phone tab and it is cut off at once. The Claude sign-in
  token never leaves this computer. On the phone the token is encrypted
  with a hardware-backed key and excluded from backups, and the app talks
  https only.
- **Session view:** reads `~/.claude/projects/*/<session>.jsonl` (last
  512 KB) while the dropdown is open; nothing is copied or sent.
- **Processes:** `claude -p` runs are stopped when you press Stop, when the
  extension is disabled, and (via `setpriv --pdeathsig`) if GNOME Shell
  exits.

## Development

`dev/harness/` holds scripts that run a throwaway headless GNOME Shell on a
private D-Bus with isolated settings, plus fake MPRIS players, for testing
without touching the live session (`run-shell.sh`, `stop.sh`, `eval.sh`,
`shot.sh`, ...).

## Credits and license

GPL-3.0-or-later (see [LICENSE](LICENSE)).

- MPRIS discovery and player selection adapted from
  [Dynamic Music Pill](https://github.com/Andbal23/dynamic-music-pill) (GPL-3.0).
- The Always and "reply in terminal" approval choices, the question card,
  the live session view and the drop-to-hold shelf follow [Coucou](https://github.com/Louis-CFM/coucou) (MIT, Copyright (c)
  2026 Louis Raillé). Coucou's name, Mochi character, icon and sounds are not
  used.
- Plan usage approach adapted from
  [Claudeland](https://github.com/FabioSM46/claudeland) (MIT; notice kept in `usage.js`).

Unofficial; not affiliated with Anthropic.
