# Claude Island

A GNOME Shell 50 extension that turns the whole top bar into a little pixel-art
world for [Claude Code](https://claude.com/claude-code): an orange robot and its
lavender girlfriend live in a meadow behind your top bar buttons, go to work in
their mountain home while Claude is working, and sing along to your music.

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
  (low, medium, high), an optional "continue conversation" mode, plan usage
  (5-hour session and week), and an approval card for tools Claude wants to
  use from the panel.
- **Music.** Media controls in the panel (MPRIS), with Spotify album covers.
  When music plays the robots sing on the free space left of the clock, with
  the current lyric line shown karaoke-style and synced to the song (lyrics
  from [LRCLIB](https://lrclib.net)). At work they keep singing.
- **Light on CPU.** Static scenery is drawn once; sprites move by actor
  translation; one timer per scene runs only while something moves.

## Install

```sh
gnome-extensions pack --force \
  --extra-source=island.js --extra-source=robot.js --extra-source=scene.js \
  --extra-source=banner.js --extra-source=lyrics.js --extra-source=status.js \
  --extra-source=panel.js --extra-source=ask.js --extra-source=media.js \
  --extra-source=usage.js --extra-source=permission-hook.sh --extra-source=LICENSE \
  --schema=schemas/org.gnome.shell.extensions.claude-island.gschema.xml .
gnome-extensions install --force claude-island@danebuechler.shell-extension.zip
glib-compile-schemas ~/.local/share/gnome-shell/extensions/claude-island@danebuechler/schemas
```

Log out and back in (Wayland), then `gnome-extensions enable claude-island@danebuechler`.

### Claude Code hooks (for the robots' working state)

```sh
mkdir -p ~/.claude/hooks
install -m 755 hooks/claude-island-status.sh ~/.claude/hooks/
```

Then merge the `hooks` block from [`hooks/hooks.json`](hooks/hooks.json) into
`~/.claude/settings.json` (back the file up first).

## Uninstall

```sh
gnome-extensions uninstall claude-island@danebuechler
rm ~/.claude/hooks/claude-island-status.sh
rm -rf ~/.cache/claude-status ~/.cache/claude-island ~/.local/share/claude-island
dconf reset -f /org/gnome/shell/extensions/claude-island/
```

Remove the hook entries that run `claude-island-status.sh` from
`~/.claude/settings.json`.

## Privacy and security

- **Network:** the extension contacts only `api.anthropic.com` (plan usage,
  using Claude Code's own sign-in token, which is never logged or stored),
  `lrclib.net` (lyrics: title, artist, album and length of songs from music
  apps only; never browser tabs or videos) and Spotify's image servers
  (`*.scdn.co`, `*.spotifycdn.com`) for album covers. Covers from any other
  address are ignored.
- **Caches** (`~/.cache/claude-island`, `~/.local/share/claude-island`) are
  created private (`0700`) and hold only usage percentages, lyrics, covers and
  the panel's Claude conversations.
- **Approvals from the panel:** the approval card always shows the full
  command or file content. Blank-line padding is made visible, and anything
  too long to review (over 1,500 characters or 30 lines) can only be denied.
  The approval hook receives its folder on the command line, not through the
  environment, so tools Claude runs don't inherit it. Requests left
  unanswered for 5 minutes are denied.
- **Processes:** `claude -p` runs are stopped when you press Stop, when the
  extension is disabled, and (via `setpriv --pdeathsig`) if GNOME Shell
  exits.
- The terminal Claude Code sessions are untouched: the panel's approval hook
  is passed only to the panel's own runs.

## Development

`dev/harness/` holds scripts that run a throwaway headless GNOME Shell on a
private D-Bus with isolated settings, plus fake MPRIS players, for testing
without touching the live session (`run-shell.sh`, `stop.sh`, `eval.sh`,
`shot.sh`, ...).

## Credits and license

GPL-3.0-or-later (see [LICENSE](LICENSE)).

- MPRIS discovery and player selection adapted from
  [Dynamic Music Pill](https://github.com/Andbal23/dynamic-music-pill) (GPL-3.0).
- Plan usage approach adapted from
  [Claudeland](https://github.com/FabioSM46/claudeland) (MIT; notice kept in `usage.js`).
- Lyrics from [LRCLIB](https://lrclib.net).

Unofficial; not affiliated with Anthropic.
