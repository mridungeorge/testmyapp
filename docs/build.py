"""Build both distributions from a reviewed checkout. Run from the repository root."""
from pathlib import Path
import re, json, zipfile
md=Path('SKILL.md').read_text(encoding='utf-8')
assert "const runner = '"+json.loads(Path('package.json').read_text())['version']+"'" in Path('scripts/run.cjs').read_text(), 'Version in run.cjs and package.json differ'
refs=re.findall(r'\]\((references/[a-z-]+\.md)\)',md)
refs=list(dict.fromkeys(refs))
assert len(refs)==8 and set(refs)=={str(p) for p in Path('references').glob('*.md')}
helpers=['scripts/qa.py','scripts/journeys.spec.cjs','scripts/run.cjs','scripts/web.cjs','scripts/device.cjs',
 'scripts/app.cjs','scripts/checks.cjs','scripts/security.cjs','scripts/report.cjs']
assert set(helpers)=={p.as_posix() for p in Path('scripts').iterdir() if p.is_file()}
files=['SKILL.md',*refs,*helpers]
Path('dist/standalone').mkdir(parents=True,exist_ok=True)
out=Path('dist/test-my-app.zip')
with zipfile.ZipFile(out,'w',compression=zipfile.ZIP_DEFLATED) as z:
 for f in files:
  member=zipfile.ZipInfo('test-my-app/'+f)
  member.create_system=3
  member.external_attr=0o100644 << 16
  z.writestr(member,Path(f).read_bytes(),compress_type=zipfile.ZIP_DEFLATED)
with zipfile.ZipFile(out) as z:
 assert z.testzip() is None and len(z.namelist())==len(files)
def subref(m):
 return '**'+m[1]+'** ('+Path(m[2]).stem+')'
md=re.sub(r'\[([^\]]*)\]\((references/[^)]+\.md)\)',subref,md)
md=md.replace('Resolve resources relative to this SKILL.md.', 'All guides and all helper scripts are inside this document. Read the relevant sections below. If a helper is needed, copy every named code block from Embedded helpers verbatim into a fresh private scripts directory, each under the file name in its heading, and use that absolute path. Never overwrite an existing file. If execution is unavailable use the equivalent manual procedure and disclose limitations.')
md=md.replace('## Establish the target','In Claude Code, place this file at `~/.claude/skills/test-my-app/SKILL.md` or `.claude/skills/test-my-app/SKILL.md`. Start with `/test-my-app preflight`.\n\n## Establish the target')
for name in ['strategy','coverage','hands-on','product-quality','engineering','ledger','browser-runner','sources']:
 text=Path('references/'+name+'.md').read_text(encoding='utf-8').replace('beside this skill','from Embedded helpers').replace('Copy the spec into that directory','Use the embedded spec in that directory')
 text=re.sub(r'^# (.*)$',lambda m:'## '+name+' · '+m[1],text,count=1)
 md+='\n'+text
md+='\n## Embedded helpers\n'
for path,lang in zip(helpers,['python']+['javascript']*(len(helpers)-1)):
 md+='\n### '+path+'\n\n```'+lang+'\n'+Path(path).read_text(encoding='utf-8')+'```\n'
assert md.count('```')%2==0
for item in re.findall(r'```json\n(.*?)\n```',md,re.S):json.loads(item)
Path('dist/standalone/SKILL.md').write_text(md,encoding='utf-8')
