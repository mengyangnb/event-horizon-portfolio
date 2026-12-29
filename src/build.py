"""Build a local single-file site from editable content, shaders, audio and type."""
from base64 import b64encode
from pathlib import Path
import json, re, sys

ROOT=Path(__file__).resolve().parent
OUT=Path(sys.argv[1]) if len(sys.argv)>1 else ROOT.parent/'index.html'
TYPES={'.woff2':'font/woff2','.webp':'image/webp','.png':'image/png','.jpg':'image/jpeg',
       '.jpeg':'image/jpeg','.avif':'image/avif','.m4a':'audio/mp4','.mp3':'audio/mpeg',
       '.wav':'audio/wav','.ogg':'audio/ogg'}

def read(name):
    return (ROOT/name).read_text(encoding='utf-8')

def embed_file(name):
    file=(ROOT/name).resolve()
    if ROOT not in file.parents or file.suffix.lower() not in TYPES:
        raise ValueError('Unsupported local resource '+str(name))
    return 'data:'+TYPES[file.suffix.lower()]+';base64,'+b64encode(file.read_bytes()).decode('ascii')

def style(m):
    def url(match):
        name=match[2]
        if name.startswith(('data:','#')):return match[0]
        return "url('"+embed_file(name)+"')"
    css=re.sub(r'''url\(\s*(['"]?)([^'")]+)\1\s*\)''',url,read(m[1]))
    return '<style>\n'+css+'\n</style>'

def javascript(m):
    code=read(m[1])
    if m[1]=='photos.js':
        code=re.sub(r'''(["'])(photos/[^"']+)\1''',lambda x:'"'+embed_file(x[2])+'"',code)
    if '</script' in code.lower():raise ValueError('Escape closing script in '+m[1])
    return '<script>\n'+code+'\n</script>'

def embed_json(html,id_,obj):
    start='<script type="application/json" id="'+id_+'">'
    i=html.index(start)+len(start)
    end=html.index('</script>',i)
    data=json.dumps(obj,ensure_ascii=False,separators=(',',':')).replace('<',r'\u003c')
    return html[:i]+data+html[end:]

def publishable_articles():
    raw=json.loads(read('posts.json'))
    if not isinstance(raw,list):raise ValueError('posts.json must be a list')
    result=[];seen=set()
    for post in raw:
        if post.get('draft') or post.get('published') is False:continue
        slug=str(post.get('slug','')).strip()
        if not slug or slug in seen or re.search(r'[/#?]',slug):
            raise ValueError('Missing, invalid or duplicate article slug '+slug)
        if not post.get('title') or not (post.get('body') or post.get('paragraphs') or post.get('text')):
            raise ValueError('Missing title or content in '+slug)
        seen.add(slug);result.append(post)
    return result

def build():
    if OUT.resolve()==ROOT/'index.html':raise ValueError('Keep the editable template.')
    if OUT.suffix.lower() not in ('.html','.htm'):raise ValueError('Output should be HTML.')
    p=read('index.html')
    p=re.sub(r'<link rel="stylesheet" href="([^"]+\.css)">',style,p)
    p=re.sub(r'<script src="([^"]+\.js)"></script>',javascript,p)
    p=embed_json(p,'journal-data',publishable_articles())
    music={}
    for f in sorted((ROOT/'audio').glob('*')):
        if not TYPES.get(f.suffix.lower(),'').startswith('audio'):continue
        if f.stem in music: raise ValueError('Choose just one audio file named '+f.stem)
        music[f.stem]=embed_file(f)
    p=embed_json(p,'score-data',music)
    license_text=read('fonts/plex-license.txt')
    note='<script type="text/plain" id="font-license">\nIBM Plex Mono, Latin\n'+license_text+'\n</script>\n'
    OUT.write_bytes(p.replace('</body>',note+'</body>').encode('utf-8'))
    print('Created',OUT,OUT.stat().st_size,'bytes')

if __name__=='__main__':build()
