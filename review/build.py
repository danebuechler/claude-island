import html, json, os, sys
root = os.path.expanduser('~/claude-island')
order = ['metadata.json','extension.js','island.js','robot.js','status.js','panel.js','ask.js','media.js',
         'stylesheet.css','schemas/org.gnome.shell.extensions.claude-island.gschema.xml',
         'hooks/claude-island-status.sh','hooks/hooks.json']
role = {
 'metadata.json':'Extension identity; GNOME 50 only; names the settings schema.',
 'extension.js':'Entry point. Puts the pill in the center box (slot 0) and wires the status watcher, panel, Claude runner and media watcher. disable() tears everything down.',
 'island.js':'The top bar pill: robot / equalizer bars / label, display priority, done flash, width morph.',
 'robot.js':'The robot, drawn with Cairo: bob, blink, glow, happy eyes.',
 'status.js':'Watches ~/.cache/claude-status and reports idle / working / done / waiting.',
 'panel.js':'The pop-down card: media row, ask box, model + effort selectors, continue toggle, answer area; morph open/close, Escape and click-outside.',
 'ask.js':'Runs claude -p in the background from its own folder (~/.local/share/claude-island/workdir), with Stop and a 10-minute limit.',
 'media.js':'MPRIS detection and controls. Contains the code adapted from Dynamic Music Pill (GPL-3.0); see the header.',
 'stylesheet.css':'All styling. Pill values copied from your Dynamic Music Pill settings.',
 'schemas/org.gnome.shell.extensions.claude-island.gschema.xml':'Saved choices: model, effort, continue.',
 'hooks/claude-island-status.sh':'Claude Code hook. Will be copied to ~/.claude/hooks/. Writes ~/.cache/claude-status.',
 'hooks/hooks.json':'The hooks block that will be merged into ~/.claude/settings.json.',
}
lang = lambda f: {'js':'javascript','json':'json','css':'css','xml':'xml','sh':'bash'}[f.rsplit('.',1)[1]]
settings = json.load(open(os.path.expanduser('~/.claude/settings.json')))
merged = dict(settings); merged['hooks'] = json.load(open(f'{root}/hooks/hooks.json'))['hooks']
files_html = []; nav = []
for f in order:
    src = open(f'{root}/{f}').read(); n = src.count('\n')
    fid = 'f-' + f.replace('/','-').replace('.','-')
    nav.append(f'<li><a href="#{fid}"><code>{html.escape(f)}</code></a><span class="n">{n}</span></li>')
    files_html.append(f'''<section class="file" id="{fid}"><header><h3><code>{html.escape(f)}</code></h3><span class="n">{n} lines</span></header>
<p class="role">{html.escape(role[f])}</p><div class="code"><pre><code class="language-{lang(f)}">{html.escape(src)}</code></pre></div></section>''')
tpl = open(sys.argv[1]).read()
out = (tpl.replace('%%NAV%%','\n'.join(nav)).replace('%%FILES%%','\n'.join(files_html))
          .replace('%%SETTINGS_BEFORE%%', html.escape(json.dumps(settings, indent=2)))
          .replace('%%SETTINGS_AFTER_HEAD%%', html.escape(json.dumps({k:v for k,v in merged.items() if k!='hooks'}, indent=2)[:-2] + ',\n  "hooks": { …the 9 events from hooks/hooks.json… }\n}')))
open(sys.argv[2],'w').write(out)
print(len(out))
