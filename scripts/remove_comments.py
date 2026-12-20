import io
import os
import re

LINE_START_BLOCK = re.compile(r'^[ \t]*/\*[\s\S]*?\*/[ \t]*\n', re.MULTILINE)
LINE_START_LINE = re.compile(r'^[ \t]*//[^\n]*\n', re.MULTILINE)
JSX_BLOCK = re.compile(r'\{/\*[\s\S]*?\*/\}', re.MULTILINE)


def ocisti(text: str) -> str:
    out = text
    prev = None
    while prev != out:
        prev = out
        out = LINE_START_BLOCK.sub('', out)
        out = JSX_BLOCK.sub('', out)
        out = LINE_START_LINE.sub('', out)
    out = re.sub(r'\n{3,}', '\n\n', out)
    return out


targets = []
for root in ['dashboard/src', 'gateway/src', 'scripts']:
    for dp, _d, fs in os.walk(root):
        for f in fs:
            if f.endswith(('.ts', '.tsx', '.js', '.mjs', '.cjs')):
                targets.append(os.path.join(dp, f))
for f in os.listdir('.'):
    if f.endswith(('.ts', '.tsx', '.js', '.mjs', '.cjs')):
        targets.append(f)

changed = []
for p in targets:
    src = io.open(p, encoding='utf-8', newline='').read()
    out = ocisti(src)
    if out != src:
        io.open(p, 'w', encoding='utf-8', newline='').write(out)
        changed.append(p)

print('ocisceno:', len(changed))
for c in changed:
    print('  ', c)
