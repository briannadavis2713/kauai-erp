import cv2, json, sys
from reportlab.graphics.barcode import code128 as c
pat = {''.join(str('abcd'.index(ch.lower())+1) for ch in v): k for k, v in c._patterns.items()}
def decode(path):
    img = cv2.imread(path, cv2.IMREAD_GRAYSCALE); h, w = img.shape
    # barcode white box sits bottom-left; scan the row through its middle
    for y in range(int(h*0.72), int(h*0.88), 4):
        row = img[y, :int(w*0.35)] < 128
        runs, cur, n = [], row[0], 0
        for px in row:
            if px == cur: n += 1
            else: runs.append((cur, n)); cur, n = px, 1
        runs.append((cur, n))
        bars = [r for r in runs]
        # find first dark run inside white box: take sequence of runs between first and last dark of length>=60 elements
        # locate the barcode region: longest stretch of alternating short runs
        # the barcode = the longest run of alternating dark/light segments with no long gap
        best, cur_seq = [], []
        for d, n in bars:
            if n > 25:
                if len(cur_seq) > len(best): best = cur_seq
                cur_seq = []
            else:
                cur_seq.append((d, n))
        if len(cur_seq) > len(best): best = cur_seq
        while best and not best[0][0]: best = best[1:]
        while best and not best[-1][0]: best = best[:-1]
        if len(best) < 31: continue
        seq = best
        widths = [n for _, n in seq]
        total = sum(widths)
        for k in range(1, 25):                      # try each possible symbol count (11 modules per symbol + 2)
            module = total / (11 * k + 2)
            mods = [max(1, round(x / module)) for x in widths]
            s_ = ''.join(map(str, mods)); vals = []; i = 0
            while i < len(s_):
                chunk = s_[i:i+7] if len(s_) - i == 7 else s_[i:i+6]
                if chunk not in pat: break
                vals.append(pat[chunk]); i += len(chunk)
            if i == len(s_) and len(vals) >= 4 and vals[0] == 104 and vals[-1] == 106:
                data, chk = vals[1:-2], vals[-2]
                if (104 + sum(v * (j + 1) for j, v in enumerate(data))) % 103 == chk:
                    return ''.join(chr(v + 32) for v in data)
    return None
ok = True
for bc in sys.argv[1:]:
    r = decode(f'/tmp/wrap_{bc}.png'); ok &= (r == bc)
    print(('PASS' if r == bc else 'FAIL'), bc, '->', r)
sys.exit(0 if ok else 1)
