import io
import re

p = 'docs/ZA-NOVI-RACUNAR.md'
s = io.open(p, encoding='utf-8').read()

i = s.find('## 6b. Bolji ASR')
if i > 0:
    blok = s[i:]
    s = s[:i].rstrip() + '\n'
    oznaka = '## 7. Provjere prije prvog poziva'
    j = s.find(oznaka)
    if j > 0:
        s = s[:j] + blok.rstrip() + '\n\n' + s[j:]
        io.open(p, 'w', encoding='utf-8').write(s)
        print('premjesteno')
print([l for l in io.open(p, encoding='utf-8').read().split('\n') if l.startswith('## ')])
