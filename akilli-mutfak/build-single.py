from pathlib import Path
p=Path(__file__).parent
html=(p/'index.html').read_text(encoding='utf-8').replace('<link rel="manifest" href="manifest.webmanifest">','').replace('<link rel="icon" href="icon-192.png">','').replace('<link rel="stylesheet" href="style.css">','<style>'+ (p/'style.css').read_text(encoding='utf-8')+'</style>')
for n in ['theme','data','engine','integration','app','upgrade','release','cart','connected']:
    html=html.replace(f'<script src="{n}.js"></script>','<script>'+ (p/(n+'.js')).read_text(encoding='utf-8').replace('</script>','<\\/script>')+'</script>')
(p/'Hizir-Bey-Akilli-Mutfak-v0.5.5.html').write_text(html, encoding='utf-8')
