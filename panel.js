// SPDX-License-Identifier: GPL-3.0-or-later
// The expanded pop-down: the pill morphs downward into this card.

import GObject from 'gi://GObject';
import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import Clutter from 'gi://Clutter';
import Graphene from 'gi://Graphene';
import Pango from 'gi://Pango';
import Shell from 'gi://Shell';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

import {MeadowBanner, GrassStrip} from './banner.js';
import {UsageWatcher, formatResetIn} from './usage.js';
import {describeSuggestion} from './approvals.js';
import {QuestionCard} from './question.js';
import {SessionView} from './sessions.js';
import {ShelfView} from './shelf.js';
import {ClipboardView} from './clipboard.js';
import {PhoneView} from './phone.js';

const CARD_WIDTH = 420;
const CONTENT_WIDTH = CARD_WIDTH - 2 * 2; // the card's 2px border; rows pad themselves
const MORPH_MS = 300;
const MARGIN = 8;
const GAP_BELOW_BAR = 6; // the open card sits this far below the top bar

const MODELS = [['opus', 'Opus'], ['sonnet', 'Sonnet'], ['haiku', 'Haiku']];
const EFFORTS = [['low', 'Low'], ['medium', 'Medium'], ['high', 'High']];

// Light Markdown -> Pango: escape first, then bold, inline code, headings,
// code fences. Anything else is shown as written.
function markdownToPango(text) {
    let inFence = false;
    return text.split('\n').map(line => {
        if (/^\s*```/.test(line)) {
            inFence = !inFence;
            return null;
        }
        let s = GLib.markup_escape_text(line, -1);
        if (inFence)
            return `<tt>${s}</tt>`;
        s = s.replace(/^#{1,6}\s+(.*)$/, '<b>$1</b>');
        s = s.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
        s = s.replace(/`([^`]+)`/g, '<tt>$1</tt>');
        return s;
    }).filter(l => l !== null).join('\n');
}

// Plain-English title and the text to review for an approval request.
// Approving something you can't see is unsafe, so the detail is never cut
// silently: it is shown in full, with any content being written listed too,
// and when it is too long to read sensibly the card offers Deny only.
const MAX_REVIEW_CHARS = 1500;
const MAX_REVIEW_LINES = 30;

// Make whitespace tricks visible: a run of blank lines could otherwise push
// the dangerous part of a command out of view.
function revealBlankRuns(text) {
    return text.replace(/\r/g, '').replace(/\n(?:[ \t]*\n){2,}/g, m => {
        const n = (m.match(/\n/g) || []).length - 1;
        return `\n⋮ ${n} blank lines ⋮\n`;
    });
}

function describeRequest({tool, input}) {
    const titles = {
        Bash: 'Claude wants to run a command',
        Edit: 'Claude wants to edit a file',
        MultiEdit: 'Claude wants to edit a file',
        Write: 'Claude wants to write a file',
        NotebookEdit: 'Claude wants to edit a notebook',
        Read: 'Claude wants to read a file',
        WebFetch: 'Claude wants to open a web page',
        WebSearch: 'Claude wants to search the web',
    };
    const main = input.command ?? input.file_path ?? input.notebook_path ??
        input.url ?? input.query ?? JSON.stringify(input);
    let text = String(main);
    // For file changes, show what is being written, not just where.
    for (const [key, label] of [['content', 'content'], ['new_string', 'replace with'],
        ['new_source', 'new source']]) {
        if (typeof input[key] === 'string')
            text += `\n\n${label}:\n${input[key]}`;
    }
    if (Array.isArray(input.edits))
        text += `\n\n${input.edits.length} edit(s):\n${JSON.stringify(input.edits, null, 1)}`;
    text = revealBlankRuns(text);
    const tooLong = text.length > MAX_REVIEW_CHARS || text.split('\n').length > MAX_REVIEW_LINES;
    return {
        title: titles[tool] ?? `Claude wants to use ${tool}`,
        detail: tooLong
            ? `${text.split('\n').slice(0, MAX_REVIEW_LINES).join('\n').slice(0, MAX_REVIEW_CHARS)}\n\n… more not shown. Too long to review here, so Allow is off.`
            : text,
        tooLong,
    };
}

export const IslandPanel = GObject.registerClass({
    Signals: {'open-changed': {param_types: [GObject.TYPE_BOOLEAN]}},
}, class IslandPanel extends St.Widget {
    _init(island, settings, runner, media, approvals, shelf, clips) {
        // Full-screen, invisible overlay: catches clicks outside the card.
        super._init({
            reactive: true,
            visible: false,
            layout_manager: new Clutter.FixedLayout(),
        });
        this.add_constraint(new Clutter.BindConstraint({
            source: global.stage,
            coordinate: Clutter.BindCoordinate.ALL,
        }));

        this._island = island;
        this._settings = settings;
        this._runner = runner;
        this._media = media;
        this._approvals = approvals;
        this._shelf = shelf;
        this._clips = clips;
        this._attachments = [];
        this._isOpen = false;
        this._grab = null;

        this._card = new St.Widget({
            style_class: 'claude-island-panel',
            layout_manager: new Clutter.BinLayout(),
        });
        this.add_child(this._card);

        // Clip the content while the card grows, so it doesn't spill.
        this._clip = new St.Widget({
            layout_manager: new Clutter.BinLayout(),
            clip_to_allocation: true,
            x_expand: true,
            y_expand: true,
        });
        this._card.add_child(this._clip);

        this._content = new St.BoxLayout({
            style_class: 'claude-island-content',
            orientation: Clutter.Orientation.VERTICAL,
            x_align: Clutter.ActorAlign.START,
            y_align: Clutter.ActorAlign.START,
        });
        this._clip.add_child(this._content);

        this._buildContent();
        this._unwatchApprovals = this._approvals.watch(requests => this._showApproval(requests));
        this._showApproval(this._approvals.requests); // already waiting
        this._usage = new UsageWatcher(usage => this._setUsage(usage));
        this._setUsage(this._usage.usage); // cached numbers, if any

        Main.layoutManager.uiGroup.add_child(this);
        this._settings.connectObject(
            'changed::model', () => this._syncChoices(),
            'changed::effort', () => this._syncChoices(),
            'changed::continue-conversation', () => this._syncChoices(),
            this);
        this._syncChoices();
    }

    get isOpen() {
        return this._isOpen;
    }

    _buildContent() {
        // Pixel-art banner: night sky, grass and both robots. The title and
        // usage chips sit on top of it.
        this._banner = new MeadowBanner();
        this._content.add_child(this._banner);
        this._body = new St.BoxLayout({
            style_class: 'claude-island-body',
            orientation: Clutter.Orientation.VERTICAL,
            x_expand: true,
        });
        this._content.add_child(this._body);

        this._buildMedia();

        const header = this._banner.row;
        header.add_child(new St.Label({
            text: 'Claude',
            style_class: 'claude-island-title',
            y_align: Clutter.ActorAlign.CENTER,
        }));
        // Plan usage, right of the title: current 5-hour session and week.
        this._usageBox = new St.BoxLayout({
            style_class: 'claude-island-usage',
            y_align: Clutter.ActorAlign.CENTER,
            visible: false,
        });
        this._usageChips = {
            session: this._usageChip('Session'),
            week: this._usageChip('Week'),
        };
        header.add_child(this._usageBox);
        this._statusLabel = new St.Label({
            style_class: 'claude-island-status',
            x_expand: true,
            x_align: Clutter.ActorAlign.END,
            y_align: Clutter.ActorAlign.CENTER,
        });
        header.add_child(this._statusLabel);

        // Question box + send/stop button.
        const askRow = new St.BoxLayout({style_class: 'claude-island-ask-row'});
        this._entry = new St.Entry({
            style_class: 'claude-island-entry',
            hint_text: 'Ask Claude…',
            can_focus: true,
            x_expand: true,
        });
        this._entry.clutter_text.connect('activate', () => this._submit());
        askRow.add_child(this._entry);
        this._sendIcon = new St.Icon({icon_name: 'go-up-symbolic', icon_size: 16});
        this._sendButton = new St.Button({
            style_class: 'claude-island-send',
            child: this._sendIcon,
            can_focus: true,
            accessible_name: 'Send',
        });
        this._sendButton.connect('clicked', () => {
            if (this._runner.running)
                this._runner.cancel();
            else
                this._submit();
        });
        askRow.add_child(this._sendButton);
        this._body.add_child(askRow);

        // Files attached to the next question (from the shelf or a drop).
        this._attachRow = new St.BoxLayout({
            style_class: 'claude-island-attach-row',
            visible: false,
        });
        this._body.add_child(this._attachRow);

        // Model + effort selectors.
        const optRow = new St.BoxLayout({style_class: 'claude-island-opt-row'});
        this._modelButtons = this._segmented(optRow, 'model', MODELS);
        optRow.add_child(new St.Widget({x_expand: true}));
        this._effortButtons = this._segmented(optRow, 'effort', EFFORTS);
        this._body.add_child(optRow);

        this._buildApproval();

        // Continue toggle.
        this._continueSwitch = new PopupMenu.Switch(false);
        const contBox = new St.BoxLayout({style_class: 'claude-island-toggle-box'});
        contBox.add_child(this._continueSwitch);
        contBox.add_child(new St.Label({
            text: 'Continue conversation',
            y_align: Clutter.ActorAlign.CENTER,
        }));
        this._continueButton = new St.Button({
            style_class: 'claude-island-toggle',
            child: contBox,
            can_focus: true,
            x_align: Clutter.ActorAlign.START,
        });
        this._continueButton.connect('clicked', () => {
            this._settings.set_boolean('continue-conversation',
                !this._settings.get_boolean('continue-conversation'));
        });
        this._body.add_child(this._continueButton);

        // Answer area.
        this._answerBox = new St.BoxLayout({
            style_class: 'claude-island-answer-box',
            orientation: Clutter.Orientation.VERTICAL,
            visible: false,
        });
        const answerHeader = new St.BoxLayout();
        this._questionLabel = new St.Label({
            style_class: 'claude-island-question',
            x_expand: true,
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._questionLabel.clutter_text.ellipsize = Pango.EllipsizeMode.END;
        answerHeader.add_child(this._questionLabel);
        this._copyButton = new St.Button({
            style_class: 'claude-island-copy',
            label: 'Copy',
            can_focus: true,
            visible: false,
        });
        this._copyButton.connect('clicked', () => {
            St.Clipboard.get_default().set_text(St.ClipboardType.CLIPBOARD, this._answerText ?? '');
            this._copyButton.label = 'Copied';
        });
        answerHeader.add_child(this._copyButton);
        this._answerBox.add_child(answerHeader);

        this._answerLabel = new St.Label({style_class: 'claude-island-answer'});
        const ct = this._answerLabel.clutter_text;
        ct.line_wrap = true;
        ct.line_wrap_mode = Pango.WrapMode.WORD_CHAR;
        ct.ellipsize = Pango.EllipsizeMode.NONE;
        ct.selectable = true;
        ct.reactive = true;
        const scrollBox = new St.BoxLayout({orientation: Clutter.Orientation.VERTICAL});
        scrollBox.add_child(this._answerLabel);
        this._scroll = new St.ScrollView({
            style_class: 'claude-island-scroll',
            hscrollbar_policy: St.PolicyType.NEVER,
            vscrollbar_policy: St.PolicyType.AUTOMATIC,
            child: scrollBox,
        });
        this._answerBox.add_child(this._scroll);
        this._body.add_child(this._answerBox);

        // What the running Claude Code sessions are doing.
        this._sessions = new SessionView();
        this._sessions.connect('resized', () => this._resizeCard());
        this._body.add_child(this._sessions);

        this._buildTray();

        this._content.add_child(new GrassStrip());
    }

    // Now playing: art, title/artist, previous / play-pause / next.
    // The tray: tabs that open the shelf (held files) and more below them.
    // Closed by default so it takes one row.
    _buildTray() {
        this._tray = new St.BoxLayout({
            style_class: 'claude-island-tray',
            orientation: Clutter.Orientation.VERTICAL,
        });
        const tabs = new St.BoxLayout({style_class: 'claude-island-tray-tabs'});
        this._tray.add_child(tabs);
        this._trayBody = new St.Bin({
            style_class: 'claude-island-tray-body',
            x_expand: true,
            x_align: Clutter.ActorAlign.FILL,
            visible: false,
        });
        this._tray.add_child(this._trayBody);
        this._trayTabs = [];
        this._openTab = null;

        this._shelfView = new ShelfView(this._shelf);
        this._shelfView.connect('resized', () => this._resizeCard());
        this._shelfView.connect('attach', (_v, path) => {
            this.attach([path]);
            this._entry.grab_key_focus();
        });
        this._addTab(tabs, 'shelf', 'Shelf', 'folder-download-symbolic', this._shelfView,
            () => this._shelf.files.length);

        this._clipView = new ClipboardView(this._clips);
        this._clipView.connect('resized', () => this._resizeCard());
        this._addTab(tabs, 'clipboard', 'Clipboard', 'edit-paste-symbolic', this._clipView,
            () => this._clips.clips.length);

        this._phoneView = new PhoneView();
        this._phoneView.connect('resized', () => {
            this._syncTabs();
            this._resizeCard();
        });
        this._addTab(tabs, 'phone', 'Phone', 'phone-symbolic', this._phoneView,
            () => this._phoneView.count);
        this._body.add_child(this._tray);
    }

    _addTab(tabs, id, title, icon, view, count) {
        const label = new St.Label({y_align: Clutter.ActorAlign.CENTER});
        const box = new St.BoxLayout({style_class: 'claude-island-tray-tab-box'});
        box.add_child(new St.Icon({icon_name: icon, icon_size: 14}));
        box.add_child(label);
        const button = new St.Button({
            style_class: 'claude-island-tray-tab',
            child: box,
            can_focus: true,
            toggle_mode: true,
        });
        const tab = {id, title, view, count, label, button};
        button.connect('clicked', () => this._showTab(this._openTab === tab ? null : tab));
        tabs.add_child(button);
        this._trayTabs.push(tab);
        this._syncTabs();
    }

    _showTab(tab) {
        this._openTab = tab;
        this._trayBody.child = null;
        if (tab)
            this._trayBody.child = tab.view;
        this._trayBody.visible = !!tab;
        this._syncTabs();
        this._resizeCard();
    }

    /** Refresh the tray's counts (and the open list). */
    _syncTabs() {
        for (const t of this._trayTabs) {
            const n = t.count();
            t.label.text = n ? `${t.title} · ${n}` : t.title;
            t.button.checked = this._openTab === t;
        }
    }

    /** The shelf changed. */
    refreshShelf() {
        this._shelfView?.refresh();
        this._attachments = this._attachments.filter(f => this._shelf.files.includes(f));
        this._syncAttachments();
        this._syncTabs();
    }

    /** The clipboard history changed. */
    refreshClips() {
        this._clipView?.refresh();
        this._syncTabs();
    }

    /** Attach files to the next question. */
    attach(paths) {
        for (const p of paths) {
            if (!this._attachments.includes(p))
                this._attachments.push(p);
        }
        this._syncAttachments();
    }

    /** Open the dropdown ready to ask about the attached files. */
    openToAsk() {
        // Grow out of the middle of the bar, where the drop zone was (the
        // same anchor a click on the bar would move).
        const pill = this._island.pill;
        const [ix] = this._island.get_transformed_position();
        const m = Main.layoutManager.primaryMonitor;
        if (!this._isOpen)
            pill.translation_x = Math.round(m.x + m.width / 2 - ix - 20);
        this.open();
        this._entry.grab_key_focus();
    }

    _syncAttachments() {
        this._attachRow.destroy_all_children();
        const shown = this._attachments.slice(0, 3);
        for (const path of shown) {
            const chip = new St.Button({
                style_class: 'claude-island-attach-chip',
                can_focus: true,
                accessible_name: `Remove ${GLib.path_get_basename(path)} from the question`,
            });
            const box = new St.BoxLayout();
            box.add_child(new St.Icon({icon_name: 'mail-attachment-symbolic', icon_size: 12}));
            const name = new St.Label({text: GLib.path_get_basename(path), y_align: Clutter.ActorAlign.CENTER});
            name.clutter_text.ellipsize = Pango.EllipsizeMode.MIDDLE;
            box.add_child(name);
            box.add_child(new St.Icon({icon_name: 'window-close-symbolic', icon_size: 10}));
            chip.child = box;
            chip.connect('clicked', () => {
                this._attachments = this._attachments.filter(f => f !== path);
                this._syncAttachments();
            });
            this._attachRow.add_child(chip);
        }
        if (this._attachments.length > shown.length) {
            this._attachRow.add_child(new St.Label({
                text: `+${this._attachments.length - shown.length} more`,
                style_class: 'claude-island-attach-more',
                y_align: Clutter.ActorAlign.CENTER,
            }));
        }
        this._attachRow.visible = this._attachments.length > 0;
        this._entry.hint_text = this._attachments.length ? 'Ask about the attached files…' : 'Ask Claude…';
        this._resizeCard();
    }

    _buildMedia() {
        this._mediaRow = new St.BoxLayout({style_class: 'claude-island-media', visible: false});
        this._art = new St.Icon({
            style_class: 'claude-island-art',
            icon_size: 44,
            fallback_icon_name: 'audio-x-generic-symbolic',
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._mediaRow.add_child(this._art);

        const text = new St.BoxLayout({
            orientation: Clutter.Orientation.VERTICAL,
            x_expand: true,
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._trackTitle = new St.Label({style_class: 'claude-island-track-title'});
        this._trackArtist = new St.Label({style_class: 'claude-island-track-artist'});
        for (const l of [this._trackTitle, this._trackArtist]) {
            l.clutter_text.ellipsize = Pango.EllipsizeMode.END;
            text.add_child(l);
        }
        this._mediaRow.add_child(text);

        const mkButton = (icon, name, cb) => {
            const b = new St.Button({
                style_class: 'claude-island-media-button',
                child: new St.Icon({icon_name: icon, icon_size: 16}),
                can_focus: true,
                accessible_name: name,
                y_align: Clutter.ActorAlign.CENTER,
            });
            b.connect('clicked', cb);
            this._mediaRow.add_child(b);
            return b;
        };
        this._prevButton = mkButton('media-skip-backward-symbolic', 'Previous', () => this._media.previous());
        this._playButton = mkButton('media-playback-start-symbolic', 'Play', () => this._media.playPause());
        this._playButton.add_style_class_name('play');
        this._nextButton = mkButton('media-skip-forward-symbolic', 'Next', () => this._media.next());

        this._body.add_child(this._mediaRow);
    }

    setTrack(track) {
        if (!track) {
            this._mediaRow.hide();
            this._resizeCard();
            return;
        }
        this._trackTitle.text = track.title || track.app;
        this._trackArtist.text = track.artist || track.app;
        // Only local cover files: the URL comes from whatever app is playing
        // and must not make the shell fetch from the network.
        // track.art is a local file: the player's own, or a Spotify cover
        // downloaded by media.js. Remote addresses are never loaded here.
        this._art.gicon = /^file:\/\//i.test(track.art)
            ? new Gio.FileIcon({file: Gio.File.new_for_uri(track.art)})
            : null;
        this._playButton.child.icon_name = track.playing
            ? 'media-playback-pause-symbolic' : 'media-playback-start-symbolic';
        this._playButton.accessible_name = track.playing ? 'Pause' : 'Play';
        this._prevButton.reactive = track.canPrev;
        this._nextButton.reactive = track.canNext;
        this._playButton.reactive = track.canPlayPause;
        if (!this._mediaRow.visible) {
            this._mediaRow.show();
            this._resizeCard();
        }
    }

    _usageChip(name) {
        const chip = new St.BoxLayout({
            style_class: 'claude-island-usage-chip',
            reactive: true,
            track_hover: true,
            y_align: Clutter.ActorAlign.CENTER,
        });
        const label = new St.Label({
            style_class: 'claude-island-usage-label',
            y_align: Clutter.ActorAlign.CENTER,
        });
        const track = new St.Widget({
            style_class: 'claude-island-usage-track',
            layout_manager: new Clutter.BinLayout(),
            y_align: Clutter.ActorAlign.CENTER,
        });
        const fill = new St.Widget({
            style_class: 'claude-island-usage-fill',
            x_align: Clutter.ActorAlign.START,
            y_expand: true,
        });
        track.add_child(fill);
        const value = new St.Label({
            style_class: 'claude-island-usage-value',
            y_align: Clutter.ActorAlign.CENTER,
        });
        chip.add_child(label);
        chip.add_child(track);
        chip.add_child(value);
        this._usageBox.add_child(chip);

        const c = {chip, label, track, fill, value, name, limit: null};
        // Hovering a chip shows when that limit resets.
        chip.connect('notify::hover', () => this._syncChip(c));
        return c;
    }

    _syncChip(c) {
        const limit = c.limit;
        c.chip.visible = !!limit;
        if (!limit)
            return;
        const reset = formatResetIn(limit.resetsAt);
        c.label.text = c.chip.hover && reset ? `resets ${reset}` : c.name;
        c.track.visible = !(c.chip.hover && reset);
        c.value.text = `${limit.percent}%`;
        c.fill.width = Math.max(2, Math.round(24 * limit.percent / 100));
        for (const level of ['warn', 'high'])
            c.chip.remove_style_class_name(level);
        if (limit.percent >= 90)
            c.chip.add_style_class_name('high');
        else if (limit.percent >= 75)
            c.chip.add_style_class_name('warn');
    }

    _setUsage(usage) {
        if (!this._content)
            return;
        for (const key of ['session', 'week']) {
            this._usageChips[key].limit = usage?.[key] ?? null;
            this._syncChip(this._usageChips[key]);
        }
        this._usageBox.visible = !!(usage?.session || usage?.week);
        // The header can't fit chips and status text; the status is already
        // shown by the robot, the answer area and the approval card.
        this._statusLabel.visible = !this._usageBox.visible;
        this._resizeCard();
    }

    // Approval card: shown below the model/effort row while Claude waits for
    // permission to use a tool during a question asked from this panel.
    _buildApproval() {
        this._approval = new St.BoxLayout({
            style_class: 'claude-island-approval',
            orientation: Clutter.Orientation.VERTICAL,
            visible: false,
        });

        const head = new St.BoxLayout({style_class: 'claude-island-approval-head'});
        head.add_child(new St.Widget({
            style_class: 'claude-island-approval-dot',
            y_align: Clutter.ActorAlign.CENTER,
        }));
        this._approvalTitle = new St.Label({
            style_class: 'claude-island-approval-title',
            x_expand: true,
            y_align: Clutter.ActorAlign.CENTER,
        });
        head.add_child(this._approvalTitle);
        this._approvalCount = new St.Label({
            style_class: 'claude-island-approval-count',
            y_align: Clutter.ActorAlign.CENTER,
        });
        head.add_child(this._approvalCount);
        this._approval.add_child(head);

        // Which Claude session is asking (terminal sessions only).
        this._approvalWhere = new St.Label({style_class: 'claude-island-approval-where'});
        this._approval.add_child(this._approvalWhere);

        this._approvalDetail = new St.Label({style_class: 'claude-island-approval-detail'});
        const ct = this._approvalDetail.clutter_text;
        ct.line_wrap = true;
        ct.line_wrap_mode = Pango.WrapMode.WORD_CHAR;
        ct.ellipsize = Pango.EllipsizeMode.NONE;
        this._approval.add_child(this._approvalDetail);

        // What Always would save, in Claude's own terms.
        this._alwaysLabel = new St.Label({style_class: 'claude-island-approval-always'});
        this._alwaysLabel.clutter_text.line_wrap = true;
        this._alwaysLabel.clutter_text.ellipsize = Pango.EllipsizeMode.NONE;
        this._approval.add_child(this._alwaysLabel);

        const buttons = new St.BoxLayout({
            style_class: 'claude-island-approval-buttons',
            x_align: Clutter.ActorAlign.END,
        });
        // "Reply in terminal": the terminal's own prompt decides.
        this._terminalButton = new St.Button({
            style_class: 'claude-island-approval-button terminal',
            label: 'In terminal',
            can_focus: true,
        });
        this._denyButton = new St.Button({
            style_class: 'claude-island-approval-button deny',
            label: 'Deny',
            can_focus: true,
        });
        this._alwaysButton = new St.Button({
            style_class: 'claude-island-approval-button always',
            label: 'Always',
            can_focus: true,
        });
        this._allowButton = new St.Button({
            style_class: 'claude-island-approval-button allow',
            label: 'Allow',
            can_focus: true,
        });
        this._terminalButton.connect('clicked', () => this._answer('terminal'));
        this._denyButton.connect('clicked', () => this._answer('deny'));
        this._alwaysButton.connect('clicked', () => this._answer('always'));
        this._allowButton.connect('clicked', () => this._answer('allow'));
        buttons.add_child(this._terminalButton);
        buttons.add_child(this._denyButton);
        buttons.add_child(this._alwaysButton);
        buttons.add_child(this._allowButton);
        this._approval.add_child(buttons);

        this._body.add_child(this._approval);

        // Claude's questions get their own card.
        this._question = new QuestionCard();
        this._question.connect('submit', (_c, json) =>
            this._approvals.answerQuestions(this._question.requestId, JSON.parse(json)));
        this._question.connect('terminal', () => this._approvals.answer(this._question.requestId, 'terminal'));
        this._question.connect('skip', () => this._approvals.skipQuestions(this._question.requestId));
        this._body.add_child(this._question);
    }

    _showApproval(requests) {
        if (!this._content)
            return;
        const req = requests[0];
        this._currentRequest = req ?? null;

        if (!req) {
            if (this._approval.visible || this._question.visible) {
                this._approval.hide();
                this._question.hide();
                this._question.clear();
                this._setBusy(this._runner.running);
                this._resizeCard();
            }
            return;
        }

        if (req.tool === 'AskUserQuestion') {
            this._approval.hide();
            this._question.showRequest(req, requests.length - 1);
            this._banner.setMode('waiting');
            this._statusLabel.text = 'has a question';
            this._reveal(this._question);
            return;
        }
        this._question.hide();
        this._question.clear();

        const {title, detail, tooLong} = describeRequest(req);
        this._approvalTitle.text = title;
        this._approvalDetail.text = detail;
        const session = req.origin === 'session';
        this._approvalWhere.text = session
            ? `From Claude Code in ${GLib.path_get_basename(req.cwd || '?')} · the terminal is asking too`
            : '';
        this._approvalWhere.visible = session;
        this._terminalButton.visible = session;
        this._allowButton.visible = !tooLong;
        const always = !tooLong && req.suggestions.length > 0;
        this._alwaysButton.visible = always;
        this._alwaysLabel.text = always
            ? `Always: ${req.suggestions.map(describeSuggestion).join('; ')}`
            : '';
        this._alwaysLabel.visible = always;
        this._approvalCount.text = requests.length > 1 ? `+${requests.length - 1} more` : '';
        this._banner.setMode('waiting');
        this._statusLabel.text = 'needs your OK';

        this._reveal(this._approval);
    }

    // Fade a card in (if it isn't showing yet) and fit the panel to it.
    _reveal(card) {
        if (!card.visible) {
            card.opacity = 0;
            card.show();
            card.ease({
                opacity: 255,
                delay: 80,
                duration: 200,
                mode: Clutter.AnimationMode.EASE_OUT_QUAD,
            });
        }
        this._resizeCard();
    }

    _answer(choice) {
        if (this._currentRequest)
            this._approvals.answer(this._currentRequest.id, choice);
    }

    _segmented(parent, key, options) {
        const box = new St.BoxLayout({style_class: `claude-island-seg ${key}`});
        const buttons = new Map();
        for (const [value, label] of options) {
            const b = new St.Button({
                style_class: 'claude-island-seg-button',
                label,
                can_focus: true,
                toggle_mode: false,
            });
            b.connect('clicked', () => this._settings.set_string(key, value));
            box.add_child(b);
            buttons.set(value, b);
        }
        parent.add_child(box);
        return buttons;
    }

    _syncChoices() {
        const model = this._settings.get_string('model');
        const effort = this._settings.get_string('effort');
        for (const [v, b] of this._modelButtons)
            b.checked = v === model;
        for (const [v, b] of this._effortButtons)
            b.checked = v === effort;
        const cont = this._settings.get_boolean('continue-conversation');
        this._continueSwitch.state = cont;
        this._continueButton.checked = cont;
    }

    async _submit() {
        const question = this._entry.text.trim();
        if (!question || this._runner.running)
            return;

        const opts = {
            model: this._settings.get_string('model'),
            effort: this._settings.get_string('effort'),
            continue: this._settings.get_boolean('continue-conversation'),
            files: [...this._attachments],
        };
        this._entry.text = '';
        this._attachments = [];
        this._syncAttachments();
        this._setBusy(true);
        this._questionLabel.text = question;
        this._answerText = null;
        this._copyButton.hide();
        this._answerLabel.remove_style_class_name('error');
        this._answerLabel.text = 'thinking…';
        this._answerLabel.add_style_class_name('thinking');
        this._answerBox.show();
        this._resizeCard();

        let text, failed = false;
        try {
            text = await this._runner.ask(question, opts);
        } catch (e) {
            text = e.message;
            failed = true;
        }
        if (!this._content) // destroyed while waiting
            return;

        this._setBusy(false);
        this._answerLabel.remove_style_class_name('thinking');
        if (failed) {
            this._answerLabel.add_style_class_name('error');
            this._answerLabel.text = text;
        } else {
            // Both robots are pleased for a moment.
            this._banner.setMode('done');
            if (this._happyId)
                GLib.source_remove(this._happyId);
            this._happyId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 2500, () => {
                this._happyId = 0;
                if (this._content && !this._runner.running && !this._approval.visible && !this._question.visible)
                    this._banner.setMode('idle');
                return GLib.SOURCE_REMOVE;
            });
            this._answerText = text || '(empty reply)';
            this._answerLabel.clutter_text.set_markup(markdownToPango(this._answerText));
            this._copyButton.label = 'Copy';
            this._copyButton.show();
        }
        this._scroll.vadjustment.value = 0;
        this._resizeCard();
    }

    _setBusy(busy) {
        this._banner.setMode(busy ? 'working' : 'idle');
        this._statusLabel.text = busy ? 'thinking…' : '';
        this._sendIcon.icon_name = busy ? 'media-playback-stop-symbolic' : 'go-up-symbolic';
        this._sendButton.accessible_name = busy ? 'Stop' : 'Send';
        this._sendButton[busy ? 'add_style_class_name' : 'remove_style_class_name']('stop');
    }

    // ---- open / close -----------------------------------------------------

    toggle() {
        if (this._isOpen)
            this.close();
        else
            this.open();
    }

    _pillRect() {
        const pill = this._island.pill;
        const [x, y] = pill.get_transformed_position();
        const [w, h] = pill.get_transformed_size();
        return {x, y, width: w, height: h};
    }

    _targetRect() {
        const pill = this._pillRect();
        const monitor = Main.layoutManager.findMonitorForActor(this._island.pill) ??
            Main.layoutManager.primaryMonitor;
        const width = CARD_WIDTH;
        let x = Math.round(pill.x + pill.width / 2 - width / 2);
        x = Math.max(monitor.x + MARGIN, Math.min(x, monitor.x + monitor.width - width - MARGIN));
        // Measure the content, not the card: the card carries a fixed size
        // from its last animation.
        const [, contentH] = this._content.get_preferred_height(CONTENT_WIDTH);
        const [, height] = this._card.get_theme_node().adjust_preferred_height(0, contentH);
        // Sit just below the top bar rather than over it.
        const {panelBox} = Main.layoutManager;
        const y = Math.round(panelBox.y + panelBox.height + GAP_BELOW_BAR);
        const maxH = monitor.y + monitor.height - y - MARGIN;
        return {x, y, width, height: Math.min(height, maxH)};
    }

    open() {
        if (this._isOpen)
            return;
        this._isOpen = true;

        this._content.width = CONTENT_WIDTH;
        this._sessions.setActive(true);
        this._phoneView?.refresh();
        this.show();
        this._card.remove_all_transitions();
        this._content.remove_all_transitions();

        // Start exactly on top of the pill, then grow down and out.
        const from = this._pillRect();
        const to = this._targetRect();
        this._card.set_position(from.x, from.y);
        this._card.set_size(from.width, from.height);
        this._card.opacity = 255;
        this._content.opacity = 0;
        this._island.pill.opacity = 0;

        this._card.ease({
            x: to.x,
            y: to.y,
            width: to.width,
            height: to.height,
            duration: MORPH_MS,
            mode: Clutter.AnimationMode.EASE_OUT_BACK,
        });
        this._content.ease({
            opacity: 255,
            delay: 110,
            duration: 190,
            mode: Clutter.AnimationMode.EASE_OUT_QUAD,
        });

        this._banner.wave();
        this._grab = Main.pushModal(this, {actionMode: Shell.ActionMode.POPUP});
        // Usage: fetched when the panel opens (at most once a minute) and
        // every 5 minutes while it stays open. Nothing is polled when closed.
        this._usage.refresh(60);
        this._usageTimerId ||= GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 300, () => {
            this._usage?.refresh(0);
            return GLib.SOURCE_CONTINUE;
        });
        this._entry.clutter_text.grab_key_focus();
        this.emit('open-changed', true);
    }

    close() {
        if (!this._isOpen)
            return;
        this._isOpen = false;
        this._sessions.setActive(false);

        if (this._grab) {
            Main.popModal(this._grab);
            this._grab = null;
        }
        if (this._usageTimerId)
            GLib.source_remove(this._usageTimerId);
        this._usageTimerId = 0;

        const to = this._pillRect();
        this._content.remove_all_transitions();
        this._content.ease({
            opacity: 0,
            duration: 100,
            mode: Clutter.AnimationMode.EASE_OUT_QUAD,
        });
        this._card.remove_all_transitions();
        // Fade out while shrinking, so the card's soft shadow ends fully
        // transparent rather than as a small dark blot.
        this._card.ease({
            x: to.x,
            y: to.y,
            width: to.width,
            height: to.height,
            opacity: 0,
            duration: 240,
            mode: Clutter.AnimationMode.EASE_IN_OUT_QUAD,
            onStopped: () => {
                if (this._isOpen)
                    return;
                this.hide();
                this._island.pill.opacity = 255;
            },
        });
        this.emit('open-changed', false);
    }

    // Smoothly follow content height changes while open.
    _resizeCard() {
        if (!this._isOpen)
            return;
        const to = this._targetRect();
        this._card.ease({
            x: to.x,
            y: to.y,
            height: to.height,
            duration: 220,
            mode: Clutter.AnimationMode.EASE_OUT_QUAD,
        });
    }

    vfunc_button_press_event(event) {
        this._closeIfOutside(event);
        return Clutter.EVENT_PROPAGATE;
    }

    vfunc_touch_event(event) {
        if (event.type() === Clutter.EventType.TOUCH_BEGIN)
            this._closeIfOutside(event);
        return Clutter.EVENT_PROPAGATE;
    }

    _closeIfOutside(event) {
        const [x, y] = event.get_coords();
        const box = this._card.get_transformed_extents();
        if (!box.contains_point(new Graphene.Point({x, y})))
            this.close();
    }

    vfunc_key_press_event(event) {
        if (event.get_key_symbol() === Clutter.KEY_Escape) {
            this.close();
            return Clutter.EVENT_STOP;
        }
        return Clutter.EVENT_PROPAGATE;
    }

    destroy() {
        if (this._happyId)
            GLib.source_remove(this._happyId);
        this._happyId = 0;
        this._unwatchApprovals?.();
        this._unwatchApprovals = null;
        // Tray lists that aren't showing aren't in the card; destroy them too.
        for (const t of this._trayTabs ?? [])
            t.view.destroy();
        this._trayTabs = [];
        this._usage?.destroy();
        this._usage = null;
        if (this._usageTimerId)
            GLib.source_remove(this._usageTimerId);
        this._usageTimerId = 0;
        if (this._grab) {
            Main.popModal(this._grab);
            this._grab = null;
        }
        this._settings.disconnectObject(this);
        if (this._island?.pill)
            this._island.pill.opacity = 255;
        this._content = null;
        super.destroy();
    }
});
