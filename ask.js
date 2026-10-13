// SPDX-License-Identifier: GPL-3.0-or-later
// Runs `claude -p` in the background for the quick-ask panel.

import GLib from 'gi://GLib';
import Gio from 'gi://Gio';

// The panel's own working directory, so `--continue` only ever resumes
// conversations started from the panel, never a terminal session in ~.
export const WORK_DIR = GLib.build_filenamev([GLib.get_user_data_dir(), 'claude-island', 'workdir']);

// Where the permission hook drops approval requests for the panel.
export const PERMISSION_DIR = GLib.build_filenamev([GLib.get_user_runtime_dir(), 'claude-island', 'permissions']);

const TIMEOUT_S = 600;

function findClaude() {
    return GLib.find_program_in_path('claude') ??
        GLib.build_filenamev([GLib.get_home_dir(), '.local', 'bin', 'claude']);
}

export class ClaudeRunner {
    /** @param {string} hookPath - permission-hook.sh inside the extension */
    constructor(hookPath) {
        this._proc = null;
        this._cancellable = null;
        this._timeoutId = 0;
        this._stopping = false;
        this._hookPath = hookPath;
        this._requests = [];
        this._scanId = 0;
        // Called with the pending approval requests whenever they change:
        // [{id, tool, input}], oldest first.
        this.onPermissions = null;
    }

    get requests() {
        return this._requests;
    }

    get running() {
        return this._proc !== null;
    }

    /**
     * @param {string} question
     * @param {{model: string, effort: string, continue: boolean}} opts
     * @returns {Promise<string>} Claude's reply
     */
    ask(question, opts) {
        if (this._proc)
            return Promise.reject(new Error('Claude is already answering'));

        GLib.mkdir_with_parents(WORK_DIR, 0o700);
        this._startPermissions();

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
        argv.push('--', question);

        const launcher = new Gio.SubprocessLauncher({
            flags: Gio.SubprocessFlags.STDIN_PIPE |
                Gio.SubprocessFlags.STDOUT_PIPE |
                Gio.SubprocessFlags.STDERR_PIPE,
        });
        launcher.set_cwd(WORK_DIR);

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

    // ---- approvals --------------------------------------------------------

    _startPermissions() {
        GLib.mkdir_with_parents(PERMISSION_DIR, 0o700);
        this._permDir ??= Gio.File.new_for_path(PERMISSION_DIR);
        this._clearStale();
        if (!this._permMonitor) {
            this._permMonitor = this._permDir.monitor_directory(Gio.FileMonitorFlags.NONE, null);
            this._permMonitor.connect('changed', () => this._queueScan());
        }
        this._scan();
    }

    _queueScan() {
        if (this._scanId)
            return;
        this._scanId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 50, () => {
            this._scanId = 0;
            this._scan();
            return GLib.SOURCE_REMOVE;
        });
    }

    _scan() {
        const requests = [];
        try {
            const iter = this._permDir.enumerate_children('standard::name', Gio.FileQueryInfoFlags.NONE, null);
            let info;
            while ((info = iter.next_file(null))) {
                const name = info.get_name();
                if (!name.endsWith('.json'))
                    continue;
                const id = name.slice(0, -'.json'.length);
                if (GLib.file_test(GLib.build_filenamev([PERMISSION_DIR, `${id}.answer`]), GLib.FileTest.EXISTS))
                    continue; // already answered, the hook is about to clean up
                try {
                    const [, bytes] = this._permDir.get_child(name).load_contents(null);
                    const req = JSON.parse(new TextDecoder().decode(bytes));
                    requests.push({id, tool: req.tool_name ?? 'a tool', input: req.tool_input ?? {}});
                } catch (e) {
                    // half-written or unreadable: skip, the next event rescans
                }
            }
            iter.close(null);
        } catch (e) {
            // directory missing: no requests
        }
        requests.sort((a, b) => a.id.localeCompare(b.id));

        const key = requests.map(r => r.id).join(',');
        if (key === this._requestsKey)
            return;
        this._requestsKey = key;
        this._requests = requests;
        this.onPermissions?.(requests);
    }

    /** Answer a pending approval request. */
    answer(id, allow) {
        try {
            GLib.file_set_contents(GLib.build_filenamev([PERMISSION_DIR, `${id}.answer`]),
                allow ? 'allow' : 'deny');
        } catch (e) {
            logError(e, 'Claude Island: could not answer permission request');
        }
        this._scan();
    }

    // Deny everything still waiting (run ended or stopped); each waiting
    // hook sees its answer within 0.2s and removes its own files.
    _denyAll() {
        this._eachFile(name => {
            if (name.endsWith('.json'))
                GLib.file_set_contents(GLib.build_filenamev([PERMISSION_DIR, `${name.slice(0, -5)}.answer`]), 'deny');
        });
        this._scan();
    }

    // At the start of a run nothing can be waiting yet: anything here was
    // left by a crash, so remove it.
    _clearStale() {
        this._eachFile(name => this._permDir.get_child(name).delete(null));
    }

    _eachFile(fn) {
        if (!this._permDir)
            return;
        try {
            const iter = this._permDir.enumerate_children('standard::name', Gio.FileQueryInfoFlags.NONE, null);
            let info;
            while ((info = iter.next_file(null))) {
                try {
                    fn(info.get_name());
                } catch (e) {
                    // the hook removed it meanwhile
                }
            }
            iter.close(null);
        } catch (e) {
            // directory missing
        }
    }

    _finish() {
        this._denyAll();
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
        if (this._scanId)
            GLib.source_remove(this._scanId);
        this._scanId = 0;
        this._permMonitor?.cancel();
        this._permMonitor = null;
        this.onPermissions = null;
    }
}
