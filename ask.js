// SPDX-License-Identifier: GPL-3.0-or-later
// Runs `claude -p` in the background for the quick-ask panel.

import GLib from 'gi://GLib';
import Gio from 'gi://Gio';

import {PERMISSION_DIR} from './approvals.js';

// The panel's own working directory, so `--continue` only ever resumes
// conversations started from the panel, never a terminal session in ~.
export const WORK_DIR = GLib.build_filenamev([GLib.get_user_data_dir(), 'claude-island', 'workdir']);

const TIMEOUT_S = 600;

function findClaude() {
    return GLib.find_program_in_path('claude') ??
        GLib.build_filenamev([GLib.get_home_dir(), '.local', 'bin', 'claude']);
}

export class ClaudeRunner {
    /**
     * @param {string} hookPath - permission-hook.sh inside the extension
     * @param {ApprovalBroker} approvals - answers the run's permission requests
     */
    constructor(hookPath, approvals) {
        this._proc = null;
        this._cancellable = null;
        this._timeoutId = 0;
        this._stopping = false;
        this._hookPath = hookPath;
        this._approvals = approvals;
    }

    get running() {
        return this._proc !== null;
    }

    /**
     * @param {string} question
     * @param {{model: string, effort: string, continue: boolean, files?: string[]}} opts
     *   files: attached files; Claude may read them (their folders are added
     *   with --add-dir) and is told where they are
     * @returns {Promise<string>} Claude's reply
     */
    ask(question, opts) {
        if (this._proc)
            return Promise.reject(new Error('Claude is already answering'));

        GLib.mkdir_with_parents(WORK_DIR, 0o700);

        // The approval hook is added for this run only, on top of the user's
        // own settings; terminal sessions never see it. The folder is given
        // on the hook's command line rather than in the environment, so the
        // tools Claude runs don't inherit it.
        const hookSettings = {
            hooks: {
                PermissionRequest: [{
                    hooks: [{
                        type: 'command',
                        command: `bash ${GLib.shell_quote(this._hookPath)} ${GLib.shell_quote(PERMISSION_DIR)}`,
                        timeout: 330,
                    }],
                }],
            },
        };
        const argv = [findClaude(), '-p', '--model', opts.model, '--effort', opts.effort,
            '--settings', JSON.stringify(hookSettings)];
        // If GNOME Shell goes away mid-question (crash, logout), end claude
        // too instead of leaving it running on its own. setpriv (util-linux)
        // replaces itself with claude, so Stop still signals claude directly.
        const setpriv = GLib.find_program_in_path('setpriv');
        if (setpriv)
            argv.unshift(setpriv, '--pdeathsig', 'TERM', '--');
        if (opts.continue)
            argv.push('--continue');
        const files = (opts.files ?? []).filter(f => GLib.path_is_absolute(f));
        for (const dir of new Set(files.map(f => GLib.path_get_dirname(f))))
            argv.push('--add-dir', dir);
        if (files.length)
            question = `Attached files:\n${files.map(f => `- ${f}`).join('\n')}\n\n${question}`;
        argv.push('--', question);

        const launcher = new Gio.SubprocessLauncher({
            flags: Gio.SubprocessFlags.STDIN_PIPE |
                Gio.SubprocessFlags.STDOUT_PIPE |
                Gio.SubprocessFlags.STDERR_PIPE,
        });
        launcher.set_cwd(WORK_DIR);
        // Only a flag: the --all copy of the hook (for terminal sessions)
        // sees it and leaves this run's requests to the hook added above.
        launcher.setenv('CLAUDE_ISLAND_PANEL_RUN', '1', true);

        return new Promise((resolve, reject) => {
            let proc;
            try {
                proc = launcher.spawnv(argv);
            } catch (e) {
                reject(new Error(`Could not start claude: ${e.message}`));
                return;
            }
            this._proc = proc;
            this._cancellable = new Gio.Cancellable();
            this._timeoutId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, TIMEOUT_S, () => {
                this._timeoutId = 0;
                this.cancel();
                return GLib.SOURCE_REMOVE;
            });

            // A null stdin closes it at once, so claude doesn't wait for input.
            proc.communicate_utf8_async(null, this._cancellable, (p, res) => {
                const cancelled = this._stopping;
                this._finish();
                if (cancelled) {
                    reject(new Error('Stopped'));
                    return;
                }
                try {
                    const [, stdout, stderr] = p.communicate_utf8_finish(res);
                    if (p.get_successful()) {
                        resolve((stdout ?? '').trim());
                    } else {
                        const msg = (stderr || stdout || '').trim();
                        reject(new Error(msg || `claude exited with status ${p.get_exit_status()}`));
                    }
                } catch (e) {
                    reject(e);
                }
            });
        });
    }

    // SIGTERM (not SIGKILL) so Claude Code still runs its SessionEnd hook
    // and the status file doesn't stay on "working".
    cancel() {
        if (!this._proc)
            return;
        this._stopping = true;
        this._proc.send_signal(15);
    }

    // Anything this run still has waiting for approval is denied; each
    // waiting hook sees its answer within 0.2s and removes its own files.
    _finish() {
        this._approvals?.denyPanel();
        if (this._timeoutId)
            GLib.source_remove(this._timeoutId);
        this._timeoutId = 0;
        this._proc = null;
        this._cancellable = null;
        this._stopping = false;
    }

    destroy() {
        this.cancel();
        this._cancellable?.cancel();
        this._finish();
        this._approvals = null;
    }
}
