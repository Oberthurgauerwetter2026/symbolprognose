import json, agg
d2=json.load(open("rows_d2_2.json")); ch=json.load(open("rows_ch1_2.json")) if __import__("os").path.exists("rows_ch1_2.json") else []
r2=json.load(open("rows2.json")) if __import__("os").path.exists("rows2.json") else []
for r in ch: r["var"]="ch1_"+r["var"]
allr=[r for r in d2 if r["var"] in("pers","adv","cur","ten_half","ten","model")]+[r for r in ch if r["var"] in("ch1_ten_half","ch1_ten","ch1_model")]+r2
V=("pers","adv","cur","auto","split","ten_half","ch1_ten_half","auto_ten","split_ten","split_ten2","model","ch1_model")
L=(15,30,60,90,120)
for title,reg,f in (("Karte","karte",None),("Ost","ost",None),("8.12.","karte",lambda r:r["t"]<"2026-12-09T06"),("9.12. Stau","karte",lambda r:"2026-12-09T06"<=r["t"]<"2026-12-10T03"),("10.12. NW","karte",lambda r:r["t"]>="2026-12-10T03")):
    agg.show(agg.table(allr,reg,f,L,V),title,L)
