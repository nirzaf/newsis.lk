from english import english
from pathlib import Path
import re,shutil
base=Path('original-admin')
out=Path('qts-stage')
shutil.copytree(base,out,dirs_exist_ok=True)
shutil.copyfile('quadrate.png',out/'quadrate.png')
for f in (out/x.relative_to(base) for x in base.rglob("*")):
 if f.suffix not in ['.js','.html','.css']:continue
 s=f.read_text()
 if f.name=='index.html':
  s=s.replace('href="data:," data-placeholder-favicon','href="/app/quadrate.png"').replace('<head>','<head><title>QTS Commerce</title>')
 if 'M238.088' in s:
  i=s.index('a.jsxs(`svg`,{className:`rounded-[10px]`')
  j=s.index(']})}var s=',i)
  s=s[:i]+'a.jsx(`img`,{src:`/app/quadrate.png`,width:48,height:48,alt:`QTS Commerce`})'+s[j:]
 if 'https://docs.medusajs.com`,target' in s:
  i=s.index('f.jsx(J3.Item,{asChild:!0,children:f.jsxs(HF,{to:`https://docs.medusajs.com')
  j=s.index('f.jsxs(J3.Item,{onClick:',i)
  s=s[:i]+s[j:]
 s=re.sub('https://medusa-public-images[^, ]+?\\.png','https://admin.newsis.lk/app/quadrate.png',s)
 if f.name=='index-BNytk-7Y.js':
  s=english(s)
  for size,width in [('xsmall',24),('small',32)]:
   old='f.jsx(Zh,{variant:`squared`,size:`'+size+'`,fallback:s})'
   assert s.count(old)==1
   s=s.replace(old,'f.jsx(`img`,{src:`/app/quadrate.png`,alt:`Quadrate Tech Solutions`,width:'+str(width)+',height:'+str(width)+'})')
 s=s.replace('alt:`QTS Commerce`,','alt:`Quadrate Tech Solutions`,').replace('alt:`QTS Commerce`}', 'alt:`Quadrate Tech Solutions`}')
 s=s.replace('Medusa','QTS Commerce')
 for n in ['index-BNytk-7Y.js','dist-B7hdBE-U.js']:
  s=s.replace(n,'qts-'+n)
 f.write_text(s)
for n in ['index-BNytk-7Y.js','dist-B7hdBE-U.js']:
 f=out/'assets'/n
 f.rename(f.with_name('qts-'+n))

for f in (out/'assets').glob('*.js'):
 f.write_text(f.read_text().replace('"assets/','"qts-en-v5/').replace('`assets/','`qts-en-v5/'))
shutil.copytree(out/'assets',out/'qts-en-v5',dirs_exist_ok=True)
f=out/'index.html'
f.write_text(f.read_text().replace('/app/assets/','/app/qts-en-v5/'))
