#!/usr/bin/env python3
"""
build_site.py —— 從 JSON 重建網站資料檔
==========================================
資料流：
  data/curated_outfits.json（精選套裝唯一資料來源，直接編輯這份）
  data/all_outfits_enriched.json（mirapri 社群資料，由 pipeline.py 產生）
        ↓
  curated_outfits.js（精選，index.html 立即載入）
  mirapri_outfits.js（社群，index.html 延遲載入）

執行：python scripts/build_site.py
改完 data/curated_outfits.json 後跑這支即可。
st（取得方式分類）與 tags（卡片標籤）會自動從 source／job 欄位重新推導，
不必手動維護。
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

sys.path.insert(0, str(Path(__file__).parent))
import maindb  # noqa: E402
# 社群配裝前端資料檔的編解碼（格式定義只有這一份，見該檔檔頭）
from mira_codec import build_item_db, compact_mirapri, rehydrate_mirapri  # noqa: E402

ROOT = Path(__file__).parent.parent
CURATED_JSON = ROOT / "data" / "curated_outfits.json"
ENRICHED_PATH = ROOT / "data" / "all_outfits_enriched.json"
CURATED_JS = ROOT / "curated_outfits.js"
MIRAPRI_JS = ROOT / "mirapri_outfits.js"
DYE_COLORS_JS = ROOT / "dye_colors.js"  # 染色名 → 官方色碼（取自主庫 data/dyes.json）
MIRAPRI_HEAD_JS = ROOT / "mirapri_head.js"   # 最新 60 套，開頁直接畫第一頁用
ITEM_DB_JS = ROOT / "item_db.js"      # 社群配裝共用的裝備字典（見 compact_mirapri）
OFFICIAL_SETS_JSON = ROOT / "data" / "official_sets.json"   # build_sets.py 產出
OFFICIAL_SETS_JS = ROOT / "official_sets.js"                # 官方套裝分頁（延遲載入）
ITEM_FALLBACK = ROOT / "data" / "item_fallback_multilang.json"  # 徽章資料（dye/mb/iid）來源
XIVAPI_CACHE = ROOT / "data" / "xivapi_sets_cache.json"  # build_sets.py 產出：含 cjc_names（cjc id → 職業字串）
MIRAPRI_DYES = ROOT / "data" / "mirapri_dyes.json"     # apply_dyes.py 產生：{id: [繁中染色]}（整套 fallback）
MIRAPRI_PIECE_DYES = ROOT / "data" / "mirapri_piece_dyes.json"  # {id: {裝備日文名: [繁中染色]}}（v2 逐件）
MIRAPRI_VISIBLE = ROOT / "data" / "mirapri_visible.json"  # apply_dyes.py 產生：{id: [圖上可見裝備日文名]}
# review.html 匯出：action=="remove" 的套不顯示。
# 兩個位置都讀並取聯集——使用者常把瀏覽器下載的匯出檔直接丟在專案根目錄，
# 也可能放進 data/；兩邊的 remove 一律累積（移除過的不會因換檔復活）。
REVIEW_DECISIONS_PATHS = [ROOT / "review_decisions.json", ROOT / "data" / "review_decisions.json"]
MIRAPRI_RECON = ROOT / "data" / "mirapri_reconstructed.json"  # reconstruct_empty.py：空殼套用 OCR+DB 重建的裝備
SET_PHOTOS = ROOT / "data" / "set_photos.json"  # fetch_set_photos.py：官方套裝 wiki 模特照對應表
VIS_FLOOR = 4  # vismap 過濾後若 <此件數，視為 OCR 漏讀 → 改保留完整清單（一般幻化至少 4~5 件）

# 取得方式分類：先比對關鍵字（同一個 emoji 底下要再分家的），對不到再退回 emoji。
# 關鍵字依序比對，第一個命中就算數。
ST_KEYWORDS = [
    # 寶圖擺第一：箱子名會帶各種玩法字眼（「🗺️寶圖（無人島特殊配給貨箱）」），
    # 讓後面的 special 規則先咬到就會誤判——來源是寶圖，不是無人島玩法。
    ("寶圖", "other"),
    # 🛒 底下的「特殊玩法」——不是站著不動的商人，而是各自成一套的長期玩法
    ("重建伊修加爾德", "special"), ("無人島", "special"),
    ("宇宙探索", "special"), ("友好部族", "special"), ("友好部落", "special"),
    # 🪙 底下不是「代幣兌換」的幾種
    ("成就", "other"),          # 🪙成就獎勵
    ("Gil×", "npc"),           # 🪙Gil×N ＝ 拿金幣買，歸商店
    # 票據：官方套裝寫「🪙兌換：巧手橙票」、精選寫「🔶巧手橙票」，靠票名歸同一桶。
    # 只認「{顏色}票」——「拉札漢的三類票據」等友好部族貨幣不是票據，留在 token。
    ("橙票", "scrip"), ("紫票", "scrip"), ("白票", "scrip"),
    ("黃票", "scrip"), ("綠票", "scrip"),
    ("幻化套裝箱", "other"),    # wiki 對不出來源的殘餘
]
# 註：探索型內容（優雷卡／博茲雅）不需要關鍵字——🗺️／🗡️ emoji 就已經歸 raid。
# 曾加過「南方博茲雅→raid」，結果把「🛒義軍整備兵（南方博茲雅戰線）」這種
# 正牌 NPC 商人也拖進 raid，弊大於利，已移除。

# 取得方式 emoji → st 標籤（取 source 字串中第一個出現的 emoji）
EMOJI_ST = [
    ("🗡️", "raid"), ("🗡", "raid"),
    ("🗺️", "raid"), ("🗺", "raid"),
    ("📋", "quest"),
    ("🛒", "npc"),
    ("🪙", "token"),
    ("🔶", "scrip"), ("🟣", "scrip"),
    ("🔨", "craft"),
    ("🎲", "gs"),
    ("⚔️", "pvp"), ("⚔", "pvp"),
    ("💎", "store"),
    ("🗓️", "event"), ("🗓", "event"), ("💒", "event"),
    ("🎁", "other"),
]

# 職業 → 卡片 tag：由 _ROLE_SETS ＋ _JOB_ZH 推導（定義在下方 job 區塊之後）。
# 原本是硬寫的清單，職業改名或新增職業時會安靜地漏掉，已改為推導。
ST_TAGS = {"raid", "quest", "npc", "token", "scrip", "craft",
           "pvp", "store", "event", "gs", "special", "other"}
# 會成為篩選 tag 的取得方式（與 index.html 的 ST_TAG_SET 同步；改這裡記得同步前端）
ALL_JOB = "全職業"   # 無職業限制的 job 標籤（curated／mirapri／official 三邊都用這個字）

PIECE_DEFAULTS = {
    "slot": "", "zh": "", "en": "", "ja": "", "dye1": "—", "dye2": "—",
    "source": "—", "st": "other", "lv": "1", "job": "全職業",
    "gender": "", "race": "", "patch": "",
}


# ── 徽章標記（可染欄數 / 可上拍賣板）────────────────────────────
# 名稱→道具的「精確」索引：只在名稱唯一對應時蓋章（低信心不標，寧缺勿錯）。
def build_badge_index():
    """回 {"zh","ja","en","id"} 四張索引；值 = {"iid","dye","mb"}。
    名稱撞多件且屬性不同 → 從名稱索引剔除（寧缺勿錯）；id 索引不受影響。"""
    if not ITEM_FALLBACK.exists():
        return {"zh": {}, "ja": {}, "en": {}, "id": {}, "full": {}, "cjc_names": {}}
    items = json.loads(ITEM_FALLBACK.read_text(encoding="utf-8"))["items"]
    # 中文名一律看主庫：備選庫要連網才會更新，升版後忘了跑，新開放的裝備就一直印英文名
    # （2026-12-27：39 件 7.3 的裝備在精選配裝裡是英文，主庫早就有官方名了）
    main = {k: r["name"] for k, r in maindb.load_items().items() if r["name"]}
    for iid, v in items.items():
        v["zh"] = main.get(iid, "")
    by_zh, by_ja, by_en, by_id, by_full = {}, {}, {}, {}, {}
    _AMB = object()
    for iid, v in items.items():
        rec = {"iid": int(iid), "dye": v.get("dye", 0), "mb": bool(v.get("mb", False))}
        by_id[int(iid)] = rec
        by_full[int(iid)] = v
        for key, idx in ((v.get("zh"), by_zh), (v.get("ja"), by_ja),
                         ((v.get("en") or "").lower(), by_en)):
            if not key:
                continue
            old = idx.get(key)
            if old is None:
                idx[key] = rec
            elif old is not _AMB and (old["dye"], old["mb"]) != (rec["dye"], rec["mb"]):
                idx[key] = _AMB   # 同名不同屬性 → 放棄蓋章
    for idx in (by_zh, by_ja, by_en):
        for k in [k for k, v in idx.items() if v is _AMB]:
            del idx[k]
    # cjc id → 職業字串（job 欄推導用），來自 build_sets.py 的快取；缺檔就不推導 job
    cjc_names = {}
    if XIVAPI_CACHE.exists():
        cjc_names = json.loads(XIVAPI_CACHE.read_text(encoding="utf-8")).get("cjc_names", {})
    return {"zh": by_zh, "ja": by_ja, "en": by_en, "id": by_id,
            "full": by_full, "cjc_names": cjc_names}


def stamp_badges(piece, bidx):
    """把 iid/dye/mb 蓋進一件裝備 dict（curated 的 piece 或 mirapri 的 equipment）。

    **資料檔已記 iid 就以 iid 為準**（精選套裝 data/curated_outfits.json 已回填），
    只有沒 id 的才退回名稱比對——名稱比對遇到改版同名／官方改譯名會靜默對不到，
    該件就掉 iid、跟著失去來源與徽章（見 docs/專案慣例與記憶.md §5.9）。
    """
    iid = piece.get("iid")
    if iid:
        rec = bidx["id"].get(int(iid))
        if rec:
            piece["dye"] = rec["dye"]
            piece["mb"] = rec["mb"]
        return True          # id 是權威，就算 fallback 沒收錄也算對到
    rec = (bidx["zh"].get(piece.get("zh") or "")
           or bidx["ja"].get(piece.get("ja") or piece.get("name") or "")
           or bidx["en"].get((piece.get("en") or "").lower()))
    if rec:
        piece["iid"] = rec["iid"]
        piece["dye"] = rec["dye"]
        piece["mb"] = rec["mb"]
        return True
    return False


# ── job 欄由 cjc（ClassJobCategory）推導 ─────────────────────────
# job 也是人工手填的，2026-07-20 稽核出很多錯：自創詞「偵察職業」（ROG NIN VPR，
# 應為「忍者、劍蛇師」）、把整職能寫成單一職業（全 pranged 寫「舞者」）、只列部分職業…
# cjc 是遊戲原生的裝備職業分類，唯一權威。cjc id → 職業字串在 xivapi_sets_cache.json
# 的 cjc_names（build_sets.py 產出）；字串可能是代碼「ROG NIN VPR」、逗號代碼「ALC, CUL」
# 或英文描述「All Classes」「Disciple of the Land」。
# 職業繁中名一律讀主庫 data/equip.json 的 names 表（全站權威，見知識庫 §4.2）。
# ⚠ 這裡原本自帶一張硬寫的表，33 個裡 16 個與主庫不符：白魔法師（應為白魔道士）、
#   召喚師（召喚士）、占星術士（占星術師）、鐮刀師（奪魂者）、劍蛇師（毒蛇劍士）、
#   採伐工（園藝師）。**不要再在這裡另抄一份。**
#   （製作採集職 2026-10-11 起是台服官方名木工師…漁師；當年這裡把「師」當錯、改成「匠」，其實「師」才是官方。）
_JOB_ZH = maindb.job_names()
_ROLE_SETS = [
    ("盾衛職業", {"PLD", "WAR", "DRK", "GNB"}),
    ("治療職業", {"WHM", "SCH", "AST", "SGE"}),
    ("法系職業", {"BLM", "SMN", "RDM", "BLU", "PCT"}),
    ("遠程物理職業", {"BRD", "MCH", "DNC"}),
    ("近戰職業", {"MNK", "DRG", "NIN", "SAM", "RPR", "VPR"}),
    ("製作職業", {"CRP", "BSM", "ARM", "GSM", "LTW", "WVR", "ALC", "CUL"}),
    ("採集職業", {"MIN", "BTN", "FSH"}),
]
_COMBAT_JOBS = set().union(*[s for _, s in _ROLE_SETS[:5]])
_BASE_CLASSES = {"GLA", "MRD", "PGL", "LNC", "ARC", "ROG", "THM", "ACN", "CNJ"}
_JOB_ORDER = ["PLD", "WAR", "DRK", "GNB", "WHM", "SCH", "AST", "SGE",
              "MNK", "DRG", "NIN", "SAM", "RPR", "VPR", "BRD", "MCH", "DNC",
              "BLM", "SMN", "RDM", "BLU", "PCT", "CRP", "BSM", "ARM", "GSM",
              "LTW", "WVR", "ALC", "CUL", "MIN", "BTN", "FSH"]

# 職業 → 卡片 tag（前面留了位置的那份）。由群組名＋該群組的職業繁中名推導，
# 職業改名或新增職業都會自動跟上，不會像硬寫清單那樣安靜漏掉。
# `_ROLE_SETS` 的順序是 tank/healer/caster/pranged/melee/crafter/gatherer。
_ROLE_TAG = {"盾衛職業": "tank", "治療職業": "healer", "法系職業": "caster",
             "遠程物理職業": "pranged", "近戰職業": "melee",
             "製作職業": "crafter", "採集職業": "crafter"}
JOB_TAGS = {}
for _label, _codes in _ROLE_SETS:
    _tag = _ROLE_TAG[_label]
    _bucket = JOB_TAGS.setdefault(_tag, [])
    _bucket.append(_label)
    _bucket += [_JOB_ZH[c] for c in _codes if c in _JOB_ZH]
del _label, _codes, _tag, _bucket


def job_from_cjc(name):
    """cjc_names 的職業字串 → 站內 job 標籤（整職能→群組名／子集→列具體職業／全戰鬥→全職業）。
    對不出來回 None（不覆寫原值）。"""
    if not name:
        return None
    low = name.strip().lower()
    if (low.startswith("all class") or "disciples of war or magic" in low
            or "disciple of war or magic" in low
            or low.startswith("jobs of the disciples of war or magic")
            or low.startswith("any job of the disciples")):
        return ALL_JOB
    if low.startswith(("disciple of the hand", "any disciple of the hand")):
        return "製作職業"
    if low.startswith("disciple of the land"):
        return "採集職業"
    if low.startswith("tank"):
        return "盾衛職業"
    if low.startswith("healer"):
        return "治療職業"
    if low.startswith("melee dps"):
        return "近戰職業"
    if low.startswith("physical ranged"):
        return "遠程物理職業"
    if low.startswith("magical ranged"):
        return "法系職業"
    toks = [t for t in name.replace(",", " ").split() if t]
    if not all(t.isupper() and 2 <= len(t) <= 3 for t in toks):
        return None          # 還有沒對應到的英文描述（Physical DPS、Land or Hand…）→ 交人工
    adv = {t for t in toks if t not in _BASE_CLASSES}
    if not adv:
        return None
    if adv >= _COMBAT_JOBS:
        return ALL_JOB
    for label, s in _ROLE_SETS:
        if adv == s:
            return label
    if all(j in _JOB_ZH for j in adv):
        return "、".join(_JOB_ZH[j] for j in _JOB_ORDER if j in adv)
    return None


def apply_db_fields(piece, bidx):
    """以 iid 把 DB 的客觀欄位蓋回這件裝備（zh/ja/en/patch/lv/部位）。

    精選資料是人工輸入的，2026-07-20 稽核出 211 處與 DB 不符（版本一律填 7.0、
    等級留在預設 1、日文名濁點長音抄錯、**台服未實裝卻填自編中文名**導致 5 套被
    誤標「繁中版可幻化」）。這些欄位客觀可推導，建置時一律重算，來源檔就算被手改
    也不會飄。手填的主觀欄位（source／dye1／dye2／job…）不動。
    回傳有沒有改到東西。
    """
    rec = bidx["full"].get(int(piece["iid"])) if piece.get("iid") else None
    if not rec:
        return False
    changed = False
    for f, v in (("zh", rec.get("zh") or ""), ("ja", rec.get("ja") or ""),
                 ("en", rec.get("en") or ""), ("patch", rec.get("patch") or ""),
                 ("lv", str(rec.get("equipLevel") or "1"))):
        if f == "patch" and not v:
            continue          # DB 沒版本就別把原本的清掉
        if str(piece.get(f) or "") != v:
            piece[f] = v
            changed = True
    # 部位不動：「上身①／②」是人工標記（DB 只會回「上身」），而完全對不上代表
    # 抄到別部位的道具＝內容錯誤不是格式問題，交給 health_check.py 報出來人工處理。

    # job 由 cjc 推導（cjc_names 有此 cjc 且推得出來才覆寫，否則保留原值）
    cjc = rec.get("cjc")
    if cjc is not None:
        jl = job_from_cjc(bidx["cjc_names"].get(str(cjc), ""))
        if jl and str(piece.get("job") or "") != jl:
            piece["job"] = jl
            changed = True
    return changed


def st_from_source(source: str) -> str:
    for kw, st in ST_KEYWORDS:
        if kw in source:
            return st
    best = None
    for emoji, st in EMOJI_ST:
        idx = source.find(emoji)
        if idx >= 0 and (best is None or idx < best[0]):
            best = (idx, st)
    return best[1] if best else "other"


def is_all_job(pieces) -> bool:
    """整套沒有任何職業限制＝每件都是「全職業」（job 空白＝資料未填，不當限制但也不能單獨成立）"""
    jobs = [(p.get("job") or "").strip() for p in pieces]
    return any(j == ALL_JOB for j in jobs) and all(j in ("", ALL_JOB) for j in jobs)


def tags_from_pieces(pieces):
    tags = set()
    for p in pieces:
        job = p.get("job", "")
        for tag, jobs in JOB_TAGS.items():
            if any(j in job for j in jobs):
                tags.add(tag)
        if p.get("st") in ST_TAGS:
            tags.add(p["st"])
    if is_all_job(pieces):
        tags.add("alljob")
    return sorted(tags)


def normalize_curated(curated):
    """補預設欄位、重算 st 與 tags、基本檢查"""
    seen = set()
    for o in curated:
        oid = o.get("id", "")
        if not oid:
            print("⚠️  有套裝缺 id")
        elif oid in seen:
            print(f"⚠️  編號重複：{oid}")
        seen.add(oid)
        o.setdefault("type", "curated")
        # added＝這套大約在哪天收進圖鑑（只到「日」）。精選沒有投稿時間，前端的
        # 「投稿新→舊」排序靠它才排得進社群的時間軸；缺值會被當成最舊排到最後，
        # health_check.py 會報出來。回填來源與精度見 scripts/backfill_curated_added.py。
        for k in ("name", "color", "image", "note", "gender", "race", "added"):
            o.setdefault(k, "")
        if not o.get("gender") or not o.get("race"):
            print(f"ℹ️  {oid} 未填性別／種族（篩選時會被歸入「未指定」）")
        pieces = o.setdefault("pieces", [])
        for p in pieces:
            for k, v in PIECE_DEFAULTS.items():
                p.setdefault(k, v)
            p["st"] = st_from_source(p.get("source") or "")
        o["tags"] = tags_from_pieces(pieces)
    return curated


def transform_mirapri(o, dyemap=None, vismap=None, piecemap=None, reconmap=None, force_recon=None):
    img = o.get("image") or o.get("img") or ""
    fname = img.split("/")[-1] if img else ""
    oid = o.get("id", "")

    equips = o.get("equipments", [])
    # 空殼套（來源 0 件）若有 OCR+DB 重建清單，改用重建的（已含部位/繁中/逐件染色）。
    # force_recon：review.html 人工標記「人眼件數 > 清單」的套（投稿者漏標），即使非空殼也改用重建。
    recon_used = False
    rc = (reconmap or {}).get(oid)
    if rc and (not any(e.get("name") for e in equips) or oid in (force_recon or set())):
        equips = rc
        recon_used = True

    # 用 OCR 判斷「圖上實際畫出來」的裝備，濾掉投稿者附的替代裝備（清單比圖片多的元兇）。
    # 只有該套在 vismap 裡（= 有 OCR 過且至少認出 1 件）才過濾。
    # 但只在「過濾後仍保有完整套裝（>=VIS_FLOOR 件）」時才採用結果——否則多半是 OCR 漏讀，
    # 寧可保留完整清單，也不要把正常套裝砍到剩 2~3 件（一般幻化至少 4~5 件）。
    vis = None if recon_used else (vismap or {}).get(oid)
    if vis:
        visset = set(vis)
        filtered = [e for e in equips if e.get("name", "") in visset]
        if len(filtered) >= VIS_FLOOR:
            equips = filtered

    # 逐件染色（v2）：以裝備日文名對應 dye1/dye2；無資料則 — —，由 fallback 行顯示整套染色
    # 重建套已自帶 dye1/dye2，原樣保留
    pdye = (piecemap or {}).get(oid, {})
    out_equips = []
    for e in equips:
        e = dict(e)
        # st 一律由 source 重算，不吃 all_outfits_enriched.json 帶來的舊值——
        # 那是 pipeline.py 當年用舊分類算的，改 ST_TAGS 時不會跟著更新（曾害
        # 社群套的 🪙 停在 other、精選的 🪙 卻是 token，同一顆按鈕兩種行為）。
        e["st"] = st_from_source(e.get("source") or "")
        if recon_used:
            e.setdefault("dye1", "—")
            e.setdefault("dye2", "—")
        else:
            ds = pdye.get(e.get("name", ""), [])
            e["dye1"] = ds[0] if len(ds) >= 1 else "—"
            e["dye2"] = ds[1] if len(ds) >= 2 else "—"
        out_equips.append(e)
    has_piece = bool(pdye) or (recon_used and any(
        e.get("dye1", "—") != "—" or e.get("dye2", "—") != "—" for e in out_equips))

    return {
        "type": "mirapri",
        "id": oid,
        "name": o.get("title") or o.get("name") or "無題の投稿",
        "color": o.get("user") or "",
        "gender": o.get("gender", ""),
        "race": o.get("race", ""),
        "image": ("配裝圖片/mirapri/" + fname) if fname else "",
        "tags": [],
        "note": "",
        "timestamp": o.get("timestamp", ""),
        "equipments": out_equips,
        "dyes": (dyemap or {}).get(oid, []),  # 整套染色 fallback（繁中）
        "hasPieceDyes": has_piece,            # True：彈窗逐列已有染色，不再顯示整套 fallback 行
    }


# ── 官方套裝 → official_sets.js ────────────────────────────────
# wiki Outfit infobox 的 source-type → 站內取得方式標籤（fetch_set_photos.py 抓回）
# 幻化套裝箱本體不存在於 sources.json（0/1078），wiki 是取得方式唯一來源
WIKI_STYPE_LABEL = {
    "Premium":        "💎Mog Station",
    "Seasonal Event": "🗓️季節活動",          # 實際 label 會帶活動名，見 wiki_source_label
    "Dungeons":       "🗡️副本掉落",
    "Trials":         "🗡️討伐戰",
    "Raids":          "🗡️團隊戰",
    "V&C Dungeons":   "🗡️多變／異聞迷宮",
    "Deep Dungeons":  "🗡️深層迷宮",
    "Eureka":         "🗡️禁地優雷卡",
    "Occult Crescent": "🗡️Occult Crescent",   # 繁中版未實裝，暫留英文
    "Crafting":       "🔨製作",
    "Gathering":      "🔨採集／分解",
    "Main Scenario":  "📋主線任務",
    "Quests":         "📋任務獎勵",
    "Hall of the Novice": "📋新手訓練所",
    "PvP":            "⚔️PvP",
    "PvP (Ranked)":   "⚔️PvP 排位",
    "Gold Saucer":    "🎲金碟遊樂園",
    "Ishgardian Restoration": "🛒重建伊修加爾德",
    "Island Sanctuary": "🛒無人島開拓",
    "Cosmic Exploration": "🛒宇宙探索",
    "Allied Societies": "🛒友好部族",
    "Achievements":   "🪙成就獎勵",
    "FATE":           "🪙危命任務兌換",
    "Gil":            "🛒NPC 商店",
}


# ── 副本名繁中化 ──────────────────────────────────────────────
# wiki 的 obtain 欄給的是英文副本名（{{i|Dohn Mheg}}），台服官方名唯一權威＝
# 工具箱主庫 data/dungeons.json 的 name（由 scripts/patch-dungeon-names.mjs 以
# Teamcraft tw-instances 校正過）。對不到＝台服未開放（例：Occult Crescent），
# 保留英文原名，不用簡轉繁或自行翻譯。
DUNGEONS_JSON = ROOT.parent.parent / "data" / "dungeons.json"
_DUTY_ZH_CACHE = None


def _duty_key(name):
    """副本名正規化：去 wiki 的「 (Duty)」後綴、去冠詞 the、只留英數小寫"""
    s = name.lower()
    if s.endswith("(duty)"):
        s = s[:-6]
    s = s.strip()
    if s.startswith("the "):
        s = s[4:]
    return "".join(c for c in s if c.isalnum())


def duty_zh(name):
    """英文副本名 → 台服官方名（對不到回原字串）"""
    global _DUTY_ZH_CACHE
    if _DUTY_ZH_CACHE is None:
        _DUTY_ZH_CACHE = {}
        if DUNGEONS_JSON.exists():
            for d in json.loads(DUNGEONS_JSON.read_text(encoding="utf-8"))["data"]:
                if d.get("nameEn") and d.get("name"):
                    _DUTY_ZH_CACHE.setdefault(_duty_key(d["nameEn"]), d["name"])
    return _DUTY_ZH_CACHE.get(_duty_key(name), name)


def zh_duty_source(source):
    """取得方式字串裡的英文副本名換成台服官方名（🗡️ 開頭者才動）"""
    for prefix in ("🗡️副本掉落：", "🗡️"):
        if source.startswith(prefix):
            rest = source[len(prefix):]
            # 已是中文（無英文字母）就不動
            if not any(c.isascii() and c.isalpha() for c in rest):
                return source
            zh = duty_zh(rest)
            return source if zh == rest else prefix + zh
    return source


def _obtain_name(x):
    """obtain 條目是否像「名稱」（過濾說明文句碎片，如 'Use  obtained as…'）"""
    return (x and len(x) <= 40 and x[0].isupper()
            and not x.startswith(("Use ", "Is ", "Random ")))


def wiki_source_label(info):
    """set_photos.json 一筆的 stype/obtain → 取得方式標籤（對不出來回空字串）"""
    stype = (info or {}).get("stype") or ""
    obtain = (info or {}).get("obtain") or []
    if stype == "Seasonal Event":
        ev = next((x for x in obtain if x != "Online Store"), "")
        label = f"🗓️{ev}" if ev else "🗓️季節活動"
        if "Online Store" in obtain:
            label += "／💎商城"
        return label
    if stype == "Dungeons":   # obtain 常是 {{i|副本名}} → 帶上副本名
        ev = next((x for x in obtain if _obtain_name(x)), "")
        return f"🗡️副本掉落：{ev}" if ev else "🗡️副本掉落"
    label = WIKI_STYPE_LABEL.get(stype, "")
    if not label and "Veteran Rewards" in obtain:
        label = "💎老玩家獎勵（Veteran Rewards）"
    return label


_JOB_GROUPS_EN = {
    "tank": {"PLD", "WAR", "DRK", "GNB"},
    "healer": {"WHM", "SCH", "AST", "SGE"},
    "caster": {"BLM", "SMN", "RDM", "BLU", "PCT"},
    "pranged": {"BRD", "MCH", "DNC"},
    "melee": {"MNK", "DRG", "NIN", "SAM", "RPR", "VPR"},
    "crafter": {"CRP", "BSM", "ARM", "GSM", "LTW", "WVR", "ALC", "CUL",
                "MIN", "BTN", "FSH"},
}
_JOB_GROUP_ZH = {"tank": "盾衛職業", "healer": "治療職業", "caster": "法系職業",
                 "pranged": "遠程物理職業", "melee": "近戰職業", "crafter": "製作採集職業"}


def transform_sets():
    """official_sets.json → 前端精簡結構（st/職業 tag 建置期算好）。"""
    if not OFFICIAL_SETS_JSON.exists():
        return None
    data = json.loads(OFFICIAL_SETS_JSON.read_text(encoding="utf-8"))
    wiki_info = {}
    if SET_PHOTOS.exists():
        wiki_info = json.loads(SET_PHOTOS.read_text(encoding="utf-8"))
    out = []
    for s in data.get("sets", []):
        # 幻化套裝箱的取得方式：wiki source-type 對得出來就取代籠統的「🎁幻化套裝箱」
        source = s["source"]
        if s["layer"] == "mirage":
            lbl = wiki_source_label(wiki_info.get(s["id"]))
            if lbl:
                source = lbl
        source = zh_duty_source(source)   # 英文副本名 → 台服官方名
        codes = set((s.get("cjc_name") or "").split())
        tags = sorted(g for g, grp in _JOB_GROUPS_EN.items() if codes & grp)
        combat = {c for g in ("tank", "healer", "caster", "pranged", "melee")
                  for c in _JOB_GROUPS_EN[g]}
        cjc_raw = (s.get("cjc_name") or "").strip()
        if codes >= combat or cjc_raw.lower().startswith("all"):
            job_label = ALL_JOB   # 含 XIVAPI 的 "All Classes"
            tags = ["alljob"]  # 不掛六個職能 tag（每張卡會爆），改掛單一「全職業」
        elif len(tags) == 1:
            job_label = _JOB_GROUP_ZH[tags[0]]
        else:
            job_label = s.get("cjc_name") or ""
        out.append({
            "type": "set",
            "id": s["id"],
            "layer": s["layer"],
            # 套裝名與來源裡的商人名多半來自 Teamcraft（「布魯克·歐伽 i645 套裝」），中點照台服客戶端換成「・」
            "name_zh": maindb.official_dots(s["name_zh"]), "name_ja": s["name_ja"], "name_en": s["name_en"],
            "source": maindb.official_dots(source),
            "st": st_from_source(source or ""),
            "patch": s["patch"],
            "job": job_label,
            "tags": tags,
            "tw": bool(s.get("zh_ok")),
            "pieces": [{k: (maindb.official_dots(p[k]) if k in ("zh", "src") else p[k]) for k in
                        ("id", "slot", "zh", "ja", "en", "dye", "mb", "icon",
                         "patch", "lv", "src")
                        if k in p and p[k] != ""}
                       for p in s["pieces"]],
        })
    return out


def attach_wiki_photos(sets):
    """官方套裝掛 consolegameswiki 模特照（fetch_set_photos.py 下載）——
    官方素體全身照，最能回答「整套長什麼樣」，優先於站內配裝照。
    圖檔不存在（例如換機器沒抓圖）就不掛，退回站內照/icon 網格。"""
    if not SET_PHOTOS.exists():
        return 0
    photos = json.loads(SET_PHOTOS.read_text(encoding="utf-8"))
    n = 0
    for s in sets:
        c = photos.get(s["id"])
        if not c or "img" not in c:
            continue
        if not (ROOT / c["img"]).exists():
            continue
        s["img"] = c["img"]
        s["imgSrc"] = "wiki"     # 前端據此顯示「官方外觀圖」而非「N 件吻合」
        if c.get("src") == "ge":
            s["imgFrom"] = "ge"  # Gamer Escape 逐件模型圖（上身單件示意）
        n += 1
    return n


def attach_set_photos(sets, curated, mirapri):
    """官方套裝掛「示意照」：站內精選/社群照片中，穿了該套 ≥2 件者取吻合最多的一張。
    只補 wiki 官方照沒涵蓋的套；冷門套沒人穿過 → 不掛，前端退回 icon 網格。"""
    name2sets = {}
    for i, s in enumerate(sets):
        for p in s["pieces"]:
            for nm in (p.get("zh"), p.get("ja")):
                if nm:
                    name2sets.setdefault(nm, set()).add(i)

    best = {}   # set idx -> ((吻合件數, 精選加權), img, label)

    def consider(pieces, img, label, curated_bonus):
        if not img:
            return
        cnt = {}
        for p in pieces:
            if not isinstance(p, dict):
                continue
            for nm in (p.get("zh"), p.get("ja"), p.get("name")):
                if nm and nm in name2sets:
                    for si in name2sets[nm]:
                        cnt[si] = cnt.get(si, 0) + 1
                    break   # 一件裝備只計一次
        for si, c in cnt.items():
            if c < 2:
                continue
            score = (c, curated_bonus)
            if si not in best or score > best[si][0]:
                best[si] = (score, img, label)

    for o in curated:
        consider(o.get("pieces", []), o.get("image"),
                 f"精選 #{o.get('id','')}「{o.get('name','')}」", 1)
    for m in mirapri:
        by = f" by {m['color']}" if m.get("color") else ""
        consider(m.get("equipments", []), m.get("image"),
                 f"社群配裝{by}", 0)

    n = 0
    for si, (score, img, label) in best.items():
        if sets[si].get("img"):   # wiki 官方照已掛 → 不覆蓋
            continue
        sets[si]["img"] = img
        sets[si]["imgN"] = score[0]
        sets[si]["imgLabel"] = label
        n += 1
    return n


def main():
    curated = normalize_curated(json.loads(CURATED_JSON.read_text(encoding="utf-8")))

    # 徽章（可染/拍賣板）：以 iid 為準（精選已記 id），無 id 才用名稱對回道具 ID
    bidx = build_badge_index()
    if bidx["zh"] or bidx["ja"]:
        n_cur = sum(stamp_badges(p, bidx)
                    for o in curated for p in o.get("pieces", []))
        n_tot = sum(len(o.get("pieces", [])) for o in curated)
        # 名稱／版本／等級一律以 DB 重算（來源檔手改也不會飄，見 apply_db_fields）
        n_fix = sum(apply_db_fields(p, bidx)
                    for o in curated for p in o.get("pieces", []))
        if n_fix:
            print(f"  以 DB 校正欄位（精選）：{n_fix} 件"
                  f"（來源檔已過時，建議跑 scripts/normalize_curated_from_db.py --apply）")
        print(f"  徽章蓋章（精選）：{n_cur}/{n_tot} 件")

    dyemap = {}
    if MIRAPRI_DYES.exists():
        dyemap = json.loads(MIRAPRI_DYES.read_text(encoding="utf-8"))
    piecemap = {}
    if MIRAPRI_PIECE_DYES.exists():
        piecemap = json.loads(MIRAPRI_PIECE_DYES.read_text(encoding="utf-8"))
    vismap = {}
    if MIRAPRI_VISIBLE.exists():
        vismap = json.loads(MIRAPRI_VISIBLE.read_text(encoding="utf-8"))
    reconmap = {}
    if MIRAPRI_RECON.exists():
        reconmap = json.loads(MIRAPRI_RECON.read_text(encoding="utf-8"))

    # review.html 人工決定：先讀一次，分出 remove（不顯示）與 force_recon（人眼件數>清單→依圖重建）。
    removed, force_recon, rem_name = set(), set(), {}
    for p in REVIEW_DECISIONS_PATHS:
        if p.exists():
            for d in json.loads(p.read_text(encoding="utf-8")).get("decisions", []):
                if d.get("action") == "remove":
                    removed.add(d["id"]); rem_name[d["id"]] = d.get("name", "")
                if d.get("action") == "claude":
                    force_recon.add(d["id"])  # Claude 親讀＝權威，依圖重建取代原始清單
                ec, sh = d.get("eyeCount"), d.get("shown")
                if ec is not None and sh is not None and ec > sh and sh < 4:
                    force_recon.add(d["id"])

    # 落地「決定帳本」：root review_decisions.json 每次匯出只含「當前佇列內」的套，被移出佇列者
    # （action==remove 或 eyeCount==shown 已確認）下次匯出就不含 → 不落地會「復活」。
    # 故把 root 全部決定 merge 進 data/ 帳本（同 id 以最新為準），移除與確認才能跨匯出持久。
    data_led = ROOT / "data" / "review_decisions.json"
    led = json.loads(data_led.read_text(encoding="utf-8")) if data_led.exists() else {"decisions": []}
    by_id = {d["id"]: d for d in led.get("decisions", []) if d.get("id")}
    root_led = ROOT / "review_decisions.json"
    # ⚠ 「同 id 以最新為準」沒有逐筆時間戳，只能拿檔案 mtime 判斷誰新。root 是 review.html 的
    # 匯出檔（gitignored、只在本機），匯出後會一直留著；若它比帳本舊，代表帳本後來又被
    # check_duplicates --apply 之類寫過——這時無條件讓 root 蓋帳本，會把新決定每次建置都
    # 蓋回舊值（2026-09-15 db73a0d9 的 remove 就是這樣被 6 月的 claude 蓋掉的，見知識庫 §4.44）。
    if root_led.exists():
        root_newer = (not data_led.exists()) or root_led.stat().st_mtime > data_led.stat().st_mtime
        if root_newer:
            for d in json.loads(root_led.read_text(encoding="utf-8")).get("decisions", []):
                if d.get("id"):
                    by_id[d["id"]] = d
        else:
            print(f"  ⚠ root review_decisions.json 比 data/ 帳本舊，視為已合併過、本次不套用"
                  f"（要重新匯入請重新從 review.html 匯出）")
    merged = sorted(by_id.values(), key=lambda d: d["id"])
    new_txt = json.dumps({"_note": "決定帳本：累積所有 review.html 決定（同 id 取最新）。"
                          "root 檔每次匯出只含當前佇列，移除/確認須落地此處才不復活。",
                          "decisions": merged}, ensure_ascii=False, indent=1)
    if (not data_led.exists()) or data_led.read_text(encoding="utf-8") != new_txt:
        data_led.write_text(new_txt, encoding="utf-8")
        print(f"  決定帳本累積：{len(merged)} 筆 → data/review_decisions.json")

    enriched = json.loads(ENRICHED_PATH.read_text(encoding="utf-8"))
    arr = enriched if isinstance(enriched, list) else enriched.get("outfits", [])

    # src==claude 的圖 → 該套以 Claude 視覺讀取為權威，一律 force_recon（修剪過多/補漏）。
    cache = json.loads((ROOT / "data" / "ocr_cache.json").read_text(encoding="utf-8"))
    claude_bn = {k.replace("\\", "/").split("/")[-1] for k, v in cache.items()
                 if isinstance(v, dict) and v.get("src") == "claude"}
    for o in arr:
        if o.get("type") == "mirapri" and (o.get("image") or "").replace("\\", "/").split("/")[-1] in claude_bn:
            force_recon.add(o["id"])

    mirapri = [transform_mirapri(o, dyemap, vismap, piecemap, reconmap, force_recon) for o in arr if o.get("type") == "mirapri"]
    if bidx["zh"] or bidx["ja"]:
        n_hit = n_all = 0
        for m in mirapri:
            for eq in m.get("equipments", []):
                if isinstance(eq, dict):
                    n_all += 1
                    n_hit += stamp_badges(eq, bidx)
        print(f"  徽章蓋章（社群）：{n_hit}/{n_all} 件")
    if reconmap:
        print(f"  空殼重建合併：{sum(1 for m in mirapri if m.get('id') in reconmap)} 套")
    # 裝備的取得方式字串（enrich 快取，NPC／副本名多半是 Teamcraft 的「·」）照台服客戶端換成「・」（2026-10-11）。
    # **只動 equipments[].source**——套裝名、投稿者暱稱是玩家自己打的字，不碰。
    for m in mirapri:
        for eq in m.get("equipments", []):
            if isinstance(eq, dict) and isinstance(eq.get("source"), str):
                eq["source"] = maindb.official_dots(eq["source"])

    # 套用 action=="remove"：不顯示（其餘決定不影響網站）。
    if removed:
        before = len(mirapri)
        mirapri = [m for m in mirapri if m.get("id") not in removed]
        print(f"  依人工決定移除（不顯示）：{before - len(mirapri)} 套")

    n_piece = sum(1 for m in mirapri if m.get("hasPieceDyes"))
    print(f"  逐件染色（v2）套數：{n_piece}")

    CURATED_JS.write_text(
        "const _CURATED_RAW = " + json.dumps(curated, ensure_ascii=False) + ";\n",
        encoding="utf-8")
    # ── 社群配裝：抽共用字典後緊湊編碼（見上方 compact_mirapri 的說明）──
    itemdb = build_item_db(mirapri)
    compact, itemdb_js = compact_mirapri(mirapri, itemdb)
    back = rehydrate_mirapri(compact, itemdb_js)
    if (json.dumps(back, ensure_ascii=False, sort_keys=True)
            != json.dumps(mirapri, ensure_ascii=False, sort_keys=True)):
        # 這裡失敗代表編碼掉了東西。**不要放行**——少一個欄位在畫面上看不出來，
        # 只會變成某一欄空白，而且會一路傳到線上。
        for a, b in zip(mirapri, back):
            if json.dumps(a, ensure_ascii=False, sort_keys=True) != \
               json.dumps(b, ensure_ascii=False, sort_keys=True):
                print(f"  ⚠️  第一個對不上的套裝：{a.get('id')}")
                print(f"      原始：{json.dumps(a, ensure_ascii=False)[:400]}")
                print(f"      還原：{json.dumps(b, ensure_ascii=False)[:400]}")
                break
        raise SystemExit("❌ mirapri 緊湊編碼不是無損的，建置中止")

    # 色點表：以前是 index.html 裡手寫的 45 種，漏的、名字舊的都沒有色點也不報錯
    dyes = json.loads((Path(maindb.DATA) / "dyes.json").read_text(encoding="utf-8"))["data"]
    DYE_COLORS_JS.write_text(
        "const _DYE_COLORS = "
        + json.dumps({d["short"]: d["color"] for d in dyes}, ensure_ascii=False, separators=(",", ":"))
        + ";\n"
        # 染色名 → 染劑的道具 id：彈窗的染劑名點了開物品小卡
        + "const _DYE_ITEMS = "
        + json.dumps({d["short"]: d["id"] for d in dyes}, ensure_ascii=False, separators=(",", ":"))
        + ";\n", encoding="utf-8")
    print(f"dye_colors.js: {len(dyes)} 色")

    ITEM_DB_JS.write_text(
        "const _ITEM_DB = " + json.dumps(itemdb_js, ensure_ascii=False) + ";\n",
        encoding="utf-8")
    MIRAPRI_JS.write_text(
        "const _MIRAPRI_RAW = " + json.dumps(compact, ensure_ascii=False) + ";\n",
        encoding="utf-8")
    # 第一頁（index.html 的 PAGE_SIZE＝60）。社群全部要載 0.7MB，先給這一小份，開頁就是最後的樣子
    head = sorted(mirapri, key=lambda m: m.get("timestamp") or "", reverse=True)[:60]
    head_c, head_db = compact_mirapri(head, build_item_db(head))
    if json.dumps(rehydrate_mirapri(head_c, head_db), ensure_ascii=False, sort_keys=True) != json.dumps(head, ensure_ascii=False, sort_keys=True):
        raise SystemExit("❌ mirapri_head.js 的編碼不是無損的，建置中止")
    MIRAPRI_HEAD_JS.write_text(
        "const _MIRAPRI_HEAD = " + json.dumps({"o": head_c, "db": head_db}, ensure_ascii=False, separators=(",", ":")) + ";\n",
        encoding="utf-8")
    print(f"mirapri_head.js: 最新 {len(head)} 套 ({MIRAPRI_HEAD_JS.stat().st_size//1024} KB)")
    print(f"curated_outfits.js: {len(curated)} outfits ({CURATED_JS.stat().st_size//1024} KB)")
    print(f"item_db.js: {len(itemdb_js['d'])} 件裝備 ({ITEM_DB_JS.stat().st_size//1024} KB)")
    print(f"mirapri_outfits.js: {len(mirapri)} outfits ({MIRAPRI_JS.stat().st_size//1024} KB)"
          f"　※ 無損還原驗證通過")

    sets = transform_sets()
    if sets is not None:
        n_wiki = attach_wiki_photos(sets)
        n_photo = attach_set_photos(sets, curated, mirapri)
        print(f"  官方套裝示意照：wiki 官方照 {n_wiki} 套＋站內配裝照 {n_photo} 套"
              f" / 共 {len(sets)} 套")
        OFFICIAL_SETS_JS.write_text(
            "const _SETS_RAW = " + json.dumps(sets, ensure_ascii=False) + ";\n",
            encoding="utf-8")
        print(f"official_sets.js: {len(sets)} sets ({OFFICIAL_SETS_JS.stat().st_size//1024} KB)")
    else:
        print("official_sets.js: 略過（data/official_sets.json 不存在，先跑 build_sets.py）")
    write_site_meta(curated, mirapri, sets)
    return 0


SITE_META = ROOT / "site_meta.json"


def write_site_meta(curated, mirapri, sets):
    """頁尾的「資料更新日與套數」（2026-10-03，第二輪路線圖 glamour-meta）。

    日期**只在資料內容真的變了才更新**。重跑建置但資料沒變時日期不動——否則頁尾寫的是
    「上次有人跑過腳本」，不是「資料什麼時候更新」。
    ⚠ 雜湊要算在 **sort_keys 的資料**上，不能算輸出檔：item_db.js 裡有一個 dict 的鍵順序
    每次建置都可能不同（內容相同），拿檔案算的話每跑一次日期就跳一次。"""
    import hashlib
    from datetime import date
    h = hashlib.sha256()
    for obj in (curated, mirapri, sets):
        h.update(json.dumps(obj, ensure_ascii=False, sort_keys=True).encode("utf-8"))
    digest = h.hexdigest()[:16]
    n_curated, n_mirapri = len(curated), len(mirapri)
    n_official = len(sets) if sets is not None else None
    old = {}
    if SITE_META.exists():
        try:
            old = json.loads(SITE_META.read_text(encoding="utf-8"))
        except ValueError:
            old = {}
    meta = {
        "updated": old.get("updated") if old.get("hash") == digest else date.today().isoformat(),
        "hash": digest,
        "curated": n_curated,
        "mirapri": n_mirapri,
        "official": n_official if n_official is not None else old.get("official"),
    }
    if meta != old:
        SITE_META.write_text(json.dumps(meta, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"site_meta.json: 資料更新 {meta['updated']}（社群 {n_mirapri}／官方 {meta['official']}／精選 {n_curated}）")


if __name__ == "__main__":
    sys.exit(main())
