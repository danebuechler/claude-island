// SPDX-License-Identifier: GPL-3.0-or-later
// Answering Claude's questions (the AskUserQuestion tool) from the dropdown:
// up to 4 questions, each single or multiple choice, with an "Other" answer
// you can type, or "In terminal" to answer there instead.
//
// The answers go back through the permission hook as Claude's own
// `answers` field ({question text: chosen label(s)}), exactly as if they
// were picked in the terminal.
//
// Follows Coucou's question card (https://github.com/Louis-CFM/coucou, MIT,
// Copyright (c) 2026 Louis Raillé); no code from it is used here.

import GObject from 'gi://GObject';
import GLib from 'gi://GLib';
import Clutter from 'gi://Clutter';
import Pango from 'gi://Pango';
import St from 'gi://St';

const MAX_QUESTIONS = 4;

function wrapped(text, styleClass) {
    const label = new St.Label({text, style_class: styleClass});
    label.clutter_text.line_wrap = true;
    label.clutter_text.line_wrap_mode = Pango.WrapMode.WORD_CHAR;
    label.clutter_text.ellipsize = Pango.EllipsizeMode.NONE;
    return label;
}

export const QuestionCard = GObject.registerClass({
    Signals: {
        // answers: JSON of {question: answer}
        'submit': {param_types: [GObject.TYPE_STRING]},
        'terminal': {},
        'skip': {},
    },
}, class QuestionCard extends St.BoxLayout {
    _init() {
        super._init({
            style_class: 'claude-island-question',
            orientation: Clutter.Orientation.VERTICAL,
            visible: false,
        });
        this._id = null;

        const head = new St.BoxLayout({style_class: 'claude-island-approval-head'});
        head.add_child(new St.Widget({
            style_class: 'claude-island-question-dot',
            y_align: Clutter.ActorAlign.CENTER,
        }));
        this._title = new St.Label({
            style_class: 'claude-island-approval-title',
            x_expand: true,
            y_align: Clutter.ActorAlign.CENTER,
        });
        head.add_child(this._title);
        this._count = new St.Label({
            style_class: 'claude-island-approval-count',
            y_align: Clutter.ActorAlign.CENTER,
        });
        head.add_child(this._count);
        this.add_child(head);

        this._where = new St.Label({style_class: 'claude-island-approval-where'});
        this.add_child(this._where);

        this._list = new St.BoxLayout({
            style_class: 'claude-island-question-list',
            orientation: Clutter.Orientation.VERTICAL,
        });
        this._scroll = new St.ScrollView({
            style_class: 'claude-island-question-scroll',
            hscrollbar_policy: St.PolicyType.NEVER,
            vscrollbar_policy: St.PolicyType.AUTOMATIC,
            child: this._list,
        });
        this.add_child(this._scroll);

        const buttons = new St.BoxLayout({
            style_class: 'claude-island-approval-buttons',
            x_align: Clutter.ActorAlign.END,
        });
        this._terminalButton = new St.Button({
            style_class: 'claude-island-approval-button terminal',
            label: 'Reply in terminal',
            can_focus: true,
        });
        this._skipButton = new St.Button({
            style_class: 'claude-island-approval-button deny',
            label: 'Skip',
            can_focus: true,
        });
        this._sendButton = new St.Button({
            style_class: 'claude-island-approval-button allow question',
            label: 'Send',
            can_focus: true,
        });
        this._terminalButton.connect('clicked', () => this.emit('terminal'));
        this._skipButton.connect('clicked', () => this.emit('skip'));
        this._sendButton.connect('clicked', () => {
            const answers = this._answers();
            if (answers)
                this.emit('submit', JSON.stringify(answers));
        });
        buttons.add_child(this._terminalButton);
        buttons.add_child(this._skipButton);
        buttons.add_child(this._sendButton);
        this.add_child(buttons);
    }

    /** The request on show, by id (null when hidden). */
    get requestId() {
        return this._id;
    }

    /**
     * Show a question request. Rebuilds only for a new request, so a
     * half-made choice survives other requests coming and going.
     * @param {object} req - {id, origin, input, cwd}
     * @param {number} more - how many other requests are waiting
     */
    showRequest(req, more) {
        this._count.text = more > 0 ? `+${more} more` : '';
        if (req.id === this._id)
            return;
        this._id = req.id;
        const questions = (Array.isArray(req.input.questions) ? req.input.questions : [])
            .slice(0, MAX_QUESTIONS);
        this._title.text = questions.length > 1
            ? `Claude has ${questions.length} questions`
            : 'Claude has a question';
        const session = req.origin === 'session';
        this._where.text = session
            ? `From Claude Code in ${GLib.path_get_basename(req.cwd || '?')} · the terminal is asking too`
            : '';
        this._where.visible = session;
        this._terminalButton.visible = session;

        this._list.destroy_all_children();
        this._questions = questions.map(q => this._buildQuestion(q));
        this._sync();
    }

    _buildQuestion(q) {
        const multi = !!q.multiSelect;
        const state = {q, multi, picked: new Set(), other: ''};
        const box = new St.BoxLayout({
            style_class: 'claude-island-question-item',
            orientation: Clutter.Orientation.VERTICAL,
        });
        const top = new St.BoxLayout({style_class: 'claude-island-question-top'});
        if (q.header) {
            top.add_child(new St.Label({
                text: String(q.header),
                style_class: 'claude-island-question-chip',
                y_align: Clutter.ActorAlign.START,
            }));
        }
        const text = wrapped(String(q.question ?? ''), 'claude-island-question-text');
        text.x_expand = true;
        top.add_child(text);
        box.add_child(top);
        if (multi)
            box.add_child(new St.Label({text: 'Pick any', style_class: 'claude-island-question-hint'}));

        state.rows = [];
        for (const opt of Array.isArray(q.options) ? q.options : []) {
            const label = String(opt.label ?? '');
            const row = new St.Button({
                style_class: 'claude-island-question-option',
                can_focus: true,
                toggle_mode: false,
                x_expand: true,
                accessible_name: label,
            });
            const inner = new St.BoxLayout({x_expand: true});
            const mark = new St.Label({
                style_class: 'claude-island-question-mark',
                y_align: Clutter.ActorAlign.START,
            });
            inner.add_child(mark);
            const words = new St.BoxLayout({orientation: Clutter.Orientation.VERTICAL, x_expand: true});
            words.add_child(wrapped(label, 'claude-island-question-label'));
            if (opt.description && opt.description !== label)
                words.add_child(wrapped(String(opt.description), 'claude-island-question-desc'));
            inner.add_child(words);
            row.child = inner;
            row.connect('clicked', () => {
                if (multi) {
                    if (state.picked.has(label))
                        state.picked.delete(label);
                    else
                        state.picked.add(label);
                } else {
                    state.picked = new Set([label]);
                    state.other = '';
                    state.entry.text = '';
                }
                this._sync();
            });
            state.rows.push({row, mark, label});
            box.add_child(row);
        }

        // "Other": type your own answer.
        state.entry = new St.Entry({
            style_class: 'claude-island-question-other',
            hint_text: 'Other answer…',
            can_focus: true,
            x_expand: true,
        });
        state.entry.clutter_text.connect('text-changed', () => {
            state.other = state.entry.text.trim();
            if (state.other && !multi)
                state.picked.clear();
            this._sync();
        });
        state.entry.clutter_text.connect('activate', () => this._sendButton.emit('clicked', 0));
        box.add_child(state.entry);
        this._list.add_child(box);
        return state;
    }

    _sync() {
        for (const s of this._questions ?? []) {
            for (const {row, mark, label} of s.rows) {
                const on = s.picked.has(label);
                mark.text = s.multi ? (on ? '☑' : '☐') : (on ? '●' : '○');
                row[on ? 'add_style_pseudo_class' : 'remove_style_pseudo_class']('checked');
            }
        }
        const ready = this._answers() !== null;
        this._sendButton.reactive = ready;
        this._sendButton[ready ? 'remove_style_pseudo_class' : 'add_style_pseudo_class']('insensitive');
    }

    // {question: answer} when every question has an answer, else null.
    // Several choices are joined with ", ", as the terminal does.
    _answers() {
        if (!this._questions?.length)
            return null;
        const answers = {};
        for (const s of this._questions) {
            const parts = s.rows.map(r => r.label).filter(l => s.picked.has(l));
            if (s.other)
                parts.push(s.other);
            if (!parts.length)
                return null;
            answers[String(s.q.question ?? '')] = parts.join(', ');
        }
        return answers;
    }

    clear() {
        this._id = null;
        this._questions = [];
        this._list.destroy_all_children();
    }
});
