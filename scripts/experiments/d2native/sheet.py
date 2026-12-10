import sys, matplotlib; matplotlib.use("Agg"); import matplotlib.pyplot as plt
from src import *
from matplotlib.colors import BoundaryNorm, ListedColormap
name, i0, step = sys.argv[1], int(sys.argv[2]), int(sys.argv[3])
D = np.load(f"{name}_d2.npz"); H = np.load(f"{name}_hyb.npz"); Rr = np.load(f"{name}_radar.npz")
lv = [0.1, 0.3, 0.6, 1, 2, 4, 8, 16]; cm = ListedColormap(["#bfe3ff", "#7fc0ff", "#3f8fe8", "#2561a1", "#1fa34a", "#f2d21f", "#e8731f"]); nm = BoundaryNorm(lv, cm.N)
fig, ax = plt.subplots(3, 6, figsize=(24, 9))
for c in range(6):
    i = i0 + c * step
    for r, (lab, S) in enumerate((("Radar", Rr), ("ICON-D2", D), ("CH1 Hybrid", H))):
        a = np.ma.masked_less(S["precipitation"][i], 0.1); ax[r, c].imshow(a, origin="lower", cmap=cm, norm=nm, aspect=1.45); ax[r, c].set_title(f"{lab} {str(D['times'][i])[11:]}"); ax[r, c].set_xticks([]); ax[r, c].set_yticks([])
plt.tight_layout(); plt.savefig(f"sheet_{name}.png", dpi=55)
