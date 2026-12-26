#!/usr/bin/env python3
"""
health_check.py — 配裝資料健檢
================================
檢查項目：
  1. 重複的套裝編號／名稱
  2. 圖片檔（原圖或縮圖擇一存在即可；含縮圖覆蓋率）
  3. 裝備缺繁中名稱、取得方式「待確認」、版本「—」
  4. 染色欄位疑似被來源文字污染（含 emoji）
  5. data/curated_outfits.json 與 curated_outfits.js 是否同步（提醒重跑 build_site.py）

執行：python scripts/health_check.py
"""
import json
import sys
from pathlib import Path

# Windows 主控台/管線預設 cp950，印 emoji/罕見字會炸——統一改 UTF-8
for _s in (sys.stdout, sys.stderr):
    try:
        _s.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass

ROOT = Path(__file__).parent.parent

def load_js(path, var):
    t = path.read_text(encoding="utf-8")
    return json.loads(t[t.index("["): t.rindex("]") + 1])

def main():
    warn = 0
    def w(msg):
        nonlocal warn
        warn += 1
        print(f"  ⚠️  {msg}")

    curated = load_js(ROOT / "curated_outfits.js", "_CURATED_RAW")

    print("── 1. 編號／名稱重複 ──")
    seen_id, seen_name = {}, {}
    for o in curated:
        if o["id"] in seen_id:
            w(f"編號重複：{o['id']}")
        seen_id[o["id"]] = True
        if o["name"] in seen_name:
            w(f"名稱重複：{seen_name[o['name']]} 與 {o['id']} 都叫「{o['name']}」")
        seen_name[o["name"]] = o["id"]

    print("── 2. 圖片檔 ──")
    def thumb_of(img):
        """彈窗層的路徑。2026-08-28 起是 AVIF（見 build_image_tiers.py）；
        還沒轉檔的環境仍有 .jpg，兩個都認。"""
        rest = img[len("配裝圖片/"):]
        base = rest if rest.lower().endswith(".jpg") else rest + ".jpg"
        d = ROOT / "配裝圖片" / "縮圖"
        avif = (d / base).with_suffix(".avif")
        return avif if avif.exists() else d / base

    def card_of(img):
        rest = img[len("配裝圖片/"):]
        base = rest if rest.lower().endswith(".jpg") else rest + ".jpg"
        return (ROOT / "配裝圖片" / "卡片" / base).with_suffix(".webp")
    only_thumb = 0
    for o in curated:
        if not o["image"]:
            continue
        has_orig = (ROOT / o["image"]).exists()
        has_thumb = o["image"].startswith("配裝圖片/") and thumb_of(o["image"]).exists()
        if not has_orig and not has_thumb:
            w(f"{o['id']} 原圖與縮圖都不存在：{o['image']}")
        elif not has_orig:
            only_thumb += 1
    if only_thumb:
        print(f"  ℹ️  {only_thumb} 套僅有縮圖（原圖已刪除，彈窗會自動改用縮圖）")
    thumb_dir = ROOT / "配裝圖片" / "縮圖"
    # 這些目錄不算「需要縮圖的來源圖」：
    #   icons（40px）／官方套裝示意照（640px）本身就是小圖
    #   卡片 ── build_image_tiers.py 的產出（320px WebP），是縮圖的下游不是來源；
    #          漏排除的話分母會多算 7,060 張，覆蓋率永遠顯示只有一半
    no_thumb_dirs = [thumb_dir, ROOT / "配裝圖片" / "icons",
                     ROOT / "配裝圖片" / "官方套裝", ROOT / "配裝圖片" / "卡片"]
    n_src = sum(1 for p in (ROOT / "配裝圖片").rglob("*")
                if p.is_file() and not any(d in p.parents for d in no_thumb_dirs)
                and p.suffix.lower() in (".jpe", ".jpg", ".jpeg", ".png", ".webp"))
    n_thumb = sum(1 for p in thumb_dir.rglob("*")
                  if p.is_file() and p.suffix.lower() in (".jpg", ".avif")) if thumb_dir.exists() else 0
    print(f"  縮圖覆蓋：{n_thumb}/{n_src}" + ("（請跑 scripts/make_thumbs.py）" if n_thumb < n_src else " ✓"))
    # 卡片層（寬 320px WebP）——缺了不會壞掉（前端 onerror 會退到彈窗層），
    # 但整頁圖片流量會從 1.4MB 變回 5.3MB，所以要報出來。
    card_dir = ROOT / "配裝圖片" / "卡片"
    n_card = sum(1 for p in card_dir.rglob("*.webp") if p.is_file()) if card_dir.exists() else 0
    n_avif = sum(1 for p in thumb_dir.rglob("*.avif")) if thumb_dir.exists() else 0
    print(f"  卡片層覆蓋：{n_card}/{n_avif}"
          + ("（請跑 scripts/build_image_tiers.py）" if n_card < n_avif else " ✓"))

    # added＝收錄日期，前端的「投稿新→舊」排序靠它把精選排進社群的時間軸。
    # 缺值不會壞掉，但那套會被當成最舊、掉到最後一頁——所以要報出來。
    no_added = [o["id"] for o in curated if not (o.get("added") or "").strip()]
    if no_added:
        w(f"{len(no_added)} 套缺 added（收錄日期）：{', '.join(no_added[:12])}"
          + ("…" if len(no_added) > 12 else "")
          + " ← 新增套裝時請填當天日期（YYYY-MM-DD），否則排序會把它當最舊")
    else:
        print(f"  收錄日期 added：{len(curated)}/{len(curated)} 已填 ✓")

    print("── 3. 裝備欄位完整度 ──")
    n_zh = n_src_unconfirmed = n_patch = 0
    for o in curated:
        for p in o["pieces"]:
            if not p["zh"]:
                n_zh += 1
            if "待確認" in (p.get("source") or ""):
                n_src_unconfirmed += 1
            if not p.get("patch"):
                n_patch += 1
    total = sum(len(o["pieces"]) for o in curated)
    print(f"  共 {total} 件：缺繁中 {n_zh}、取得方式待確認 {n_src_unconfirmed}、缺版本 {n_patch}")

    # 道具 ID：精選的權威來源是 data/curated_outfits.json 的 iid。缺 id 的件會
    # 掉徽章與 item_sources.js 的完整取得方式，而且不會有任何錯誤訊息 → 這裡擋。
    src_json = json.loads((ROOT / "data" / "curated_outfits.json").read_text(encoding="utf-8"))
    no_id = [f"#{o.get('id')} {p.get('slot')} {p.get('zh') or p.get('ja') or p.get('en')}"
             for o in src_json for p in o.get("pieces", []) if not p.get("iid")]
    if no_id:
        w(f"data/curated_outfits.json 有 {len(no_id)} 件沒有 iid"
          f"（跑 scripts/backfill_curated_iid.py --apply 回填）：{'、'.join(no_id[:5])}"
          + ("…" if len(no_id) > 5 else ""))
    else:
        print(f"  道具 ID：{total}/{total} 件已記錄 ✓")

    # 部位對不上＝抄到別部位的道具（2026-07-20 #01 腳部誤填腿部的「軍褲」，
    # 實際圖上穿的是同系列的「軍靴」）。normalize_curated_from_db.py 不會自動修這種，
    # 因為要看圖判斷，所以在這裡擋。「上身①/②」是刻意的雙上身標記，不算錯。
    fb_path = ROOT / "data" / "item_fallback_multilang.json"
    if fb_path.exists():
        fb = json.loads(fb_path.read_text(encoding="utf-8"))["items"]
        wrong_slot = []
        for o in src_json:
            for p in o.get("pieces", []):
                rec = fb.get(str(p.get("iid") or ""))
                db_slot = (rec or {}).get("slot") or ""
                cur = p.get("slot") or ""
                if db_slot and not cur.startswith(db_slot):
                    wrong_slot.append(f"#{o.get('id')} 填在「{cur}」的"
                                      f"「{p.get('zh') or p.get('ja')}」其實是「{db_slot}」道具")
        if wrong_slot:
            w(f"部位對不上 {len(wrong_slot)} 件（抄到別部位的道具，需看圖重判）："
              + "；".join(wrong_slot[:3]) + ("…" if len(wrong_slot) > 3 else ""))
        else:
            print(f"  部位對應：{total}/{total} 件相符 ✓")

    print("── 4. 染色名（必須是台服官方名）──")
    # 手填的社群譯名（深邃黑、達拉加紅…）畫面上看不出錯，只是沒有色點、穿搭卡也認不得
    official = set(json.loads((ROOT / "data" / "dye_ja_to_zh.json").read_text(encoding="utf-8")).values())
    n_dye = 0
    for o in curated:
        for p in o["pieces"]:
            for k in ("dye1", "dye2"):
                v = p.get(k) or "—"
                if v == "—":
                    continue
                n_dye += 1
                if v not in official:
                    w(f"{o['id']} {p['slot']} {k}=「{v}」不是台服官方染色名"
                      "（看圖上的日文，查 data/dye_ja_to_zh.json，不要照字面換）")
    print(f"  精選配裝 {n_dye} 格染色檢查完畢")

    print("── 5. JSON 同步 ──")
    src_m = (ROOT / "data" / "curated_outfits.json").stat().st_mtime
    js_m = (ROOT / "curated_outfits.js").stat().st_mtime
    if src_m > js_m:
        w("data/curated_outfits.json 比 curated_outfits.js 新，請執行 python scripts/build_site.py")
    else:
        print("  已同步 ✓")

    print("── 6. 官方套裝 ──")
    sets_path = ROOT / "data" / "official_sets.json"
    if not sets_path.exists():
        print("  ℹ️  data/official_sets.json 不存在（跑 scripts/build_sets.py 產生）")
    else:
        sets = json.loads(sets_path.read_text(encoding="utf-8"))["sets"]
        vis_slots = {"頭部", "上身", "手部", "腿部", "腳部"}
        seen_sid = set()
        n_thin = n_noname = 0
        icon_dir = ROOT / "配裝圖片" / "icons"
        missing_icons = 0
        need_icons = set()
        for s in sets:
            if s["id"] in seen_sid:
                w(f"套裝 ID 重複：{s['id']}")
            seen_sid.add(s["id"])
            vis = {p["slot"] for p in s["pieces"] if p["slot"] in vis_slots}
            if "上身" not in vis or len(vis) < 2:
                n_thin += 1
            if not (s["name_zh"] or s["name_ja"] or s["name_en"]):
                n_noname += 1
            for p in s["pieces"]:
                if p.get("icon"):
                    need_icons.add(p["icon"])
        for ic in need_icons:
            fp = icon_dir / f"{ic}.png"
            if not fp.exists() or fp.stat().st_size == 0:
                missing_icons += 1
        if n_thin:
            w(f"{n_thin} 套不符 v1 收錄準則（含上身＋可見件≥2）——build_sets.py 準則可能失效")
        if n_noname:
            w(f"{n_noname} 套三語名稱皆空")
        print(f"  共 {len(sets)} 套｜icon 覆蓋 {len(need_icons)-missing_icons}/{len(need_icons)}"
              + ("（請跑 scripts/fetch_icons.py）" if missing_icons else " ✓"))
        # 官方示意照（consolegameswiki）：對應表指到的圖檔要存在
        photos_path = ROOT / "data" / "set_photos.json"
        if photos_path.exists():
            photos = json.loads(photos_path.read_text(encoding="utf-8"))
            n_have = sum(1 for sid, c in photos.items()
                         if sid in seen_sid and "img" in c)
            n_lost = sum(1 for sid, c in photos.items()
                         if sid in seen_sid and "img" in c
                         and not (ROOT / c["img"]).exists())
            if n_lost:
                w(f"set_photos.json 有 {n_lost} 筆圖檔不存在（重跑 scripts/fetch_set_photos.py 可補）")
            n_orphan = sum(1 for sid in photos if sid not in seen_sid)
            print(f"  官方示意照 {n_have}/{len(sets)} 套"
                  + (f"｜{n_orphan} 筆對應的套裝 ID 已漂移（無害，不影響顯示）" if n_orphan else ""))
        else:
            print("  ℹ️  尚無官方示意照（跑 scripts/fetch_set_photos.py 抓取）")
        js_sets = ROOT / "official_sets.js"
        if not js_sets.exists() or sets_path.stat().st_mtime > js_sets.stat().st_mtime:
            w("official_sets.json 比 official_sets.js 新，請執行 python scripts/build_site.py")

    print(f"\n{'❗ 共 ' + str(warn) + ' 個警告' if warn else '✅ 全部通過'}")
    return 1 if warn else 0

if __name__ == "__main__":
    sys.exit(main())
