# -*- coding: utf-8 -*-
"""演示模式（python3 server.py --demo）和 Windows 兼容的离线测试。
不跑真的抖音 CLI、不调 DeepSeek、不连外网、不碰真的 data/：这几样都装了「绊线」，一碰就记下来，测试直接不过。
用法：python3 -I tests/demo_test.py ."""
import ast, hashlib, http.client, io, json, os, re, shutil, socket, sqlite3, subprocess, sys, tempfile, threading, time
from pathlib import Path

PROJECT = os.path.abspath(sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
sys.dont_write_bytecode = True
sys.path.insert(0, PROJECT)
import server  # noqa: E402

OK = 0
TRIPS = []       # 不该发生的事：真跑 CLI、起子进程、调 DeepSeek、连外网
DB_OPENED = []   # 这个进程打开过哪些数据库文件
REAL_DATA = os.path.realpath(os.path.join(PROJECT, "data"))


def check(cond, msg):
    global OK
    if not cond:
        raise AssertionError("✗ " + msg)
    OK += 1
    print("  ✓", msg)


def trip(name):
    def boom(*a, **k):
        TRIPS.append((name, a[:1]))
        raise AssertionError("演示模式里不该发生：" + name)
    return boom


# ---- 绊线。server.py 起子进程只用 subprocess.run，往外发请求只走 urlopen（DeepSeek）和 HTTPSConnection（短链接）
real_popen, real_sub_run = subprocess.Popen, subprocess.run
server.GATE.run = trip("GATE.run（调抖音 CLI 的唯一入口）")
subprocess.run = trip("subprocess.run（起子进程）")
server.urllib.request.urlopen = trip("urlopen（往外发请求）")
server.http.client.HTTPSConnection = trip("HTTPSConnection（往外发请求）")
real_connect = socket.socket.connect


def local_only(self, addr):
    if not (isinstance(addr, tuple) and addr[0] in ("127.0.0.1", "::1", "localhost")):
        TRIPS.append(("连外网", addr))
        raise AssertionError("演示模式里不该连外网：%r" % (addr,))
    return real_connect(self, addr)


socket.socket.connect = local_only
real_sqlite = sqlite3.connect


def spy_sqlite(path, *a, **k):
    DB_OPENED.append(os.path.realpath(path))
    return real_sqlite(path, *a, **k)


server.sqlite3.connect = spy_sqlite
os.environ["DEEPSEEK_API_KEY"] = "sk-env-key-must-not-be-read-9999"   # 环境里就算有 key，演示模式也不许读、不许露出末 4 位


def wait_tasks(limit=20):
    t0 = time.time()
    while server.AN_LIVE and time.time() - t0 < limit:
        time.sleep(0.02)
    return not server.AN_LIVE


def db_text():
    """把演示数据库里所有的字都倒出来（JSON 里转义过的中文也还原）。"""
    out = []
    for t in [r["name"] for r in server.q("SELECT name FROM sqlite_master WHERE type='table'")]:
        for row in server.q(f"SELECT * FROM {t}"):
            for v in row:
                if isinstance(v, str):
                    out.append(v)
                    if v[:1] in "[{":
                        try:
                            out.append(json.dumps(json.loads(v), ensure_ascii=False))
                        except ValueError:
                            pass
    return "\n".join(out)


def fp_hits(text, table):
    """拿文字里所有同样长度的片段去比指纹：要拦的词不明文写在这个文件里（它也会开源）。"""
    text, hits = text.lower(), []
    for n, fps in table.items():
        fps = set(fps)
        for piece in {text[i:i + n] for i in range(len(text) - n + 1)}:
            if hashlib.blake2b(piece.encode("utf-8"), digest_size=8).hexdigest() in fps:
                hits.append(piece)
    return hits


# 一百多个常见的品牌、产品、平台和公众人物的名字（小写）的指纹，按长度分组
BRAND_FP = {
    2: ["0351c5db10a771aa", "0421b2aa7c2f9c73", "0c75f8260f2d08cc", "0fb9f4087103ed3f", "106941d593897916", "13289d353ba8a2c4", "1b39dc9ee836d323",
        "1c98c16cbb49dc5e", "1e9fee200cb95656", "22f6da5066d75fee", "2c4b58466fed33c8", "2f038d6fe7e8a4aa", "4015b27ac42f1757", "41acb91179df9a3e",
        "43cad18dc6b9c6a8", "4fe78552a2071f5b", "5120ee930abf29a1", "6126eaf7f0be562d", "65da0b7a5da5f86e", "69096a6ab70f6e80", "70757f1837afcd34",
        "725798a76c506a5c", "83d4800cb28bf5f7", "8b820dc37de699f2", "8cf6ddf8e3a2025e", "8e9f210687c21f31", "906f6fc5cdcc59e4", "9a53fd3ec400e76b",
        "9daa431848481fd0", "a7e419719468b50f", "b225caf12344abee", "b3144a10378c9fbe", "b8adfa965cb02187", "b8b1c9e7834f2070", "ba392e2198617173",
        "c2ebfe6b12870498", "c499071540cf340d", "c6c5e89355814ac5", "cb858daa8c6a23be", "cd28497ce52d4241", "d00f0383c0b60e83", "d4d900dda082ec6c",
        "d80f10b8fb871bda", "d8231ee97dadc702", "dd1b97c9644b2b6b", "ddd367afff717eb9", "dfe78fb9c69fe062", "e3bafd98f15437aa", "e6a9e4383d2b0e03",
        "e7b1e5438c327d57", "eadb7713153b6c0f", "ee2ed34ba6a59754", "ee5201662efb18bf", "fa0df3da133e6457"],
    3: ["388928930ae19444", "3a129b6ea4fad5c5", "3ad9b76d044e68b5", "47e969744994c893", "5a3133e36de0cdd8", "7dafee7fa908d782", "82ed0db9939aab1a",
        "837ebf6c3957828f", "8e6d1c13aaeb2528", "92a0227158ede566", "96d09c81c332b156", "9ff1ec91465e2075", "bc8acfdbf4e7ebda", "dde60f61225002dd",
        "e93308a92025129a", "f047f792df66b5b1", "f3d587463d4da481"],
    4: ["00f8d4fd719c6654", "28a28fddd77169a8", "302a18925bad16dd", "5b03213cb1f1dcfa", "67b4223e8c28a632", "77a12ce309826b28", "7f18b2838d206904",
        "a8f6c37fcc168d8a", "b084cb7757f599d7", "cc4d563b1e7d8b34", "e06d8adc2f2a26e1"],
    5: ["0305bd50b33c3dfc", "1179ac57ba05bf03", "352836dac99f04b7", "4713fae679fcd41e", "720b993dba50611a", "960eb5a047f5aedf", "b2af79c4dc34866f",
        "e69eb90a65ec9ce5"],
    6: ["018560d5cbf63b9b", "111108613a8763a8", "2047df9c63f717dc", "21a2f39addc5283c", "3e9017c5ccba1528", "484914765a202c02", "547c217e0e323fff",
        "5bfc0c64efc10306", "9e5deaec953449f5", "bee097dd831a1919", "d00457142515c8fe", "dc01028a891a022c", "debfc01d608a0d4c", "f5f9f11db03e7f4e",
        "fa1c6d191ef36a77"],
    7: ["0dbc2e4267684f74", "18b88408cb0a7483", "61496c5f1d415dcc", "78aee5ba7ac1cd72", "7a92108f6292f9f2", "82ed5c003b2d013b", "d1ee1782efdc821c",
        "d231f0786aea9e97", "e8a234404c44d208"],
    8: ["426b32f84949d29b", "5dbd7656f0691126", "91a25c24e49381d6", "a48a3566b39bef7e", "b377e06e34a0e04f", "d5c12cd4de300abc"],
    9: ["63601b303a9ea9af", "67ab7e079fa1bef1", "9c53b898230d7240", "da575f2ee3cbb5a6", "efeca74d58fe1780"],
    10: ["5387776dd2e532b2", "5cf6ae05e3ae8952", "abcbcf7666d43941"],
    16: ["7155e54bc44e4fac"],
}

# ------------------------------------------------------------------ 1. 启动
print("1. 演示模式启动：数据写在临时文件夹，不调 CLI、不调 DeepSeek、不碰真的 data/")
check(server.DEMO is False and server.api_state.__name__ == "api_state" and server.DEMO_PORT == 8791 and server.DEMO_PORT != 8790
      and server.DEMO_TICK >= 20, "平时演示开关是关的；演示模式默认端口 8791，不和真的看板（8790）抢；模拟器的节拍是它自己的常量")
try:
    server.demo_boot(os.path.join(PROJECT, "data"))
    refused = False
except RuntimeError:
    refused = True
check(refused and server.DEMO is False and not DB_OPENED, "拿真的 data 目录来跑演示会被直接拒绝，一个文件都没打开")
tmp = tempfile.mkdtemp(prefix="dd-demo-test-")
server.DEMO_STEP = 0          # 测试里不用等进度条
server.DEMO_VERIFY = 0.05
t0 = time.time()
path = server.demo_boot(tmp)
check(server.DEMO is True and path == tmp and server.DATA_DIR == tmp and server.DB_PATH == os.path.join(tmp, "dashboard.db")
      and server.secrets_path().startswith(tmp), "进了演示模式：数据库和 key 文件的位置都换到了临时文件夹")
check(DB_OPENED == [os.path.realpath(server.DB_PATH)] and not any(p.startswith(REAL_DATA + os.sep) for p in DB_OPENED),
      "整个过程只打开过临时文件夹里的那一个数据库，没碰 data/")
check(not TRIPS and time.time() - t0 < 10, "写入虚构数据的过程中：没调 CLI、没起子进程、没调 DeepSeek、没连外网")
check(server.run_cli(["auth", "status"], 5)["error"]["code"] == "DEMO_MODE" and server.http_location("v.douyin.com", "/x/") == ""
      and server.ai_chat([{"role": "user", "content": "x"}], 8)[0] is None and "演示模式" in server.ai_chat([{"role": "user", "content": "x"}], 8)[1]
      and not TRIPS, "最后一道闸：就算有地方漏了，run_cli / 短链接解析 / ai_chat 在演示模式下也直接返回，不出门")
try:
    server.deepseek_post({}, "k")
    blocked = False
except RuntimeError:
    blocked = True
check(blocked and server.ai_key() == (server.DEMO_KEY, "demo") and "9999" not in json.dumps(server.ai_public()) and not TRIPS,
      "DeepSeek：发请求的函数直接拒绝；环境变量里的真 key 不读，末 4 位也不会露出来")

# ------------------------------------------------------------------ 2. 读接口
print("2. 每个页面都有内容可看")
st = server.api_state({})
f = st["followers"]
series = [c for _t, c in f["series"]]
check(st["demo"] is True and st["me"]["nickname"] == "示例博主" and st["me"]["avatar"] == "" and st["me"]["likes"] > 0 and st["me"]["works"] > 0
      and st["auth"]["logged_in"] is True and st["auth_needed"] is False, "/api/state 带 demo: true；账号是「示例博主」，没有头像地址，已登录")
ups, downs = sum(1 for a, b in zip(series, series[1:]) if b > a), sum(1 for a, b in zip(series, series[1:]) if b < a)
check(f["current"] == series[-1] and len(series) > 1000 and f["series"][0][0] < st["now"] - 20 * 86400 and f["series"][-1][0] >= st["now"] - 60
      and ups > 300 and downs > 20 and f["delta24"] is not None and f["delta24_span"] >= 23 * 3600 and f["today"] is not None and len(f["daily"]) >= 20,
      "粉丝走势：往回编了三周（时间相对现在），最近 24 小时和更长的都有，有涨有落")
works = st["works"]
check(len(works) == 5 and all(w["label"] and w["auto"] and w["polled"] and w["total"] > w["stored"] >= 25 and w["grow"] and w["grow"]["d"] > 0
                              and w["unanswered"] > 0 and w["new"] > 0 and len(w["totals"]) >= 30 for w in works)
      and works[0]["label"] == "三步做出第一条口播", "最近 5 条作品：都有名字、评论数、近 24 小时增长、待回复提问、新评论")
cms = {w["item_id"]: server.api_comments({"item": w["item_id"]})["comments"] for w in works}
allc = [c for v in cms.values() for c in v]
kinds = {k: sum(1 for c in allc if c[k]) for k in ("is_q", "my_reply", "fan", "batchy", "emoji_only", "is_me", "is_new", "followup")}
check(all(len(v) >= 25 for v in cms.values()) and all(n > 0 for n in kinds.values()) and kinds["batchy"] >= 12 and kinds["fan"] >= 10
      and len({c["fan"]["works"] for c in allc if c["fan"]}) >= 1 and all(c["avatar"] == "" for c in allc),
      "每条作品几十条评论：提问、回过的、铁粉、疑似批量、纯表情、自己的、新来的、待跟进的都有；头像一律留空")
ins = server.api_insights({"days": "7"})
check(sum(1 for t in ins["topics"] if t["n"] >= 3) >= 6 and ins["total"] > 100 and ins["skipped"]["batchy"] > 0 and ins["skipped"]["emoji"] > 0,
      "观众在关心什么：至少六个主题下都有评论")
check(len(st["followups"]) == 2 and len(st["sent"]) == 3 and all(s["status"] == "verified" for s in st["sent"]) and len(st["snippets"]) == 10
      and st["ideas_n"] == 5 and st["sys"]["calls_today"] > 0 and st["sys"]["cli_version"] == server.DEMO_CLI_VERSION
      and all(t["last"] and t["ok"] for t in st["poll"]["tasks"].values()) and st["poll"]["busy"] == "",
      "待跟进、发过的回复、常用回复、选题库条数、系统状态都有数；后台各项都显示同步过")
ideas = server.api_ideas({})
check(len(ideas["ideas"]) == 5 and len(ideas["history"]) >= 3 and len(ideas["analyses"]) == 2 and sum(1 for i in ideas["ideas"] if i["note"]) >= 2
      and sum(1 for i in ideas["ideas"] if i["text_chars"]) >= 2 and sum(1 for i in ideas["ideas"] if i["analysis"]) == 2
      and all(i["cover"] == "" and i["link"] == "" for i in ideas["ideas"]), "选题库：5 条收藏（有备注、有文字稿），两份评论区分析，最近搜过的词；封面和链接留空")
V1, V2 = sorted(a["vid"] for a in ideas["analyses"])
an = server.api_analysis({"id": V1})
check(an["snapshot"]["fetched"] >= 40 and an["snapshot"]["link"] == "" and len(an["analysis"]["topics"]) >= 5 and len(an["analysis"]["words"]) >= 3
      and len(an["analysis"]["questions"]) >= 5 and an["analysis"]["skipped"]["author"] == 1 and an["analysis"]["skipped"]["emoji"] >= 1
      and an["ai_ready"] and an["ai_preview"]["sent"] > 20, "评论区分析：主题、高频词、提问都数得出来")
ai = an["ai"]
texts = {c["text"] for c in an["analysis"]["comments"]}
check(ai and ai["model"] == server.DEMO_MODEL and len(ai["result"]["concerns"]) >= 3 and ai["result"]["suggestions"] and ai["result"]["questions"]
      and all(q["exact"] and q["text"] in texts for c in ai["result"]["concerns"] for q in c["quotes"]) and "不是 AI 写的" in ai["result"]["conclusion"],
      "其中一份带「AI 总结」：模型一栏写的是「演示数据」，引的原话都是那份快照里真有的评论")
av = server.api_avatar({})
check(av["ts"] and set(av["biz"]) == {"comment", "format"} and av["external"] == ["format"] and av["voice"] == {"status": 2, "has": True} and av["profile"],
      "AI 分身：三个场景两开一关，有人设、有音色状态")
cfg = server.api_settings({})
check(cfg["settings"]["positioning"] and cfg["settings"]["brands"] == ["品牌A", "品牌B"] and cfg["ai"]["configured"] and cfg["ai"]["source"] == "demo"
      and cfg["ai"]["tail"] == server.DEMO_KEY[-4:] and not os.path.exists(server.secrets_path()), "设置：有定位、两个虚构的合作品牌；key 显示成「已设置」但并没有任何 key 文件")
su = server.api_setup({})
check(su["steps"] == {"cli": True, "login": True, "key": True, "positioning": True} and su["done"] is True and su["demo"] is True and not TRIPS,
      "首次配置四步都算完成（没有去找 CLI）")
reps = {k: server.api_an_reports({"kind": k})["reports"] for k in server.AN_KINDS}
full = {k: server.api_an_report({"id": v[0]["id"]}) for k, v in reps.items()}
check(all(len(v) >= 1 for v in reps.values()) and len(reps["radar"]) == 2 and len(reps["pulse"]) == 2
      and full["radar"]["title"] == "赛道雷达：AI 工具（近 7 天）" and full["bench"]["title"].startswith("对标分析：")
      and full["mine"]["title"].startswith("我的观众：") and full["pulse"]["title"].startswith("大盘风向："),
      "四种分析各有一份报告（雷达和大盘各多留一份历史），标题用的是现在的页面名")
types = {b["t"] for r in full.values() for b in r["blocks"]}
check(types == {"lead", "stats", "bars", "items", "suggest", "quotes", "faq", "videos", "note"},
      "报告里前端会画的九种块都出现了：结论、关键数字、条形分布、条目、建议、评论原话、常见问题、来源视频、说明")
B = {k: {b.get("title") or b["t"]: b for b in r["blocks"]} for k, r in full.items()}
ratio = B["radar"]["同质化程度"]
check(len(ratio["items"]) == 1 and not ratio.get("ai") and re.search(r"\d+%", ratio["items"][0]["title"]) and full["radar"]["blocks"][0]["t"] == "lead"
      and len(B["radar"]["大家都在讲什么"]["rows"]) == 5 and sum(r["n"] for r in B["radar"]["大家都在讲什么"]["rows"]) == 18
      and any("新冒出来" in i["meta"] for i in B["radar"]["新且独特的"]["items"]) and len(full["radar"]["videos"]) == 20,
      "赛道雷达：结论、5 个话题簇（条数是按样本数出来的）、一个占比、和上一期对比出来的新话题、20 条来源视频")
flags = [i.get("flag") for r in full.values() for b in r["blocks"] if b["t"] in ("suggest", "faq") for i in b["items"] if i.get("flag")]
check(len(flags) >= 3 and all("注意甲方关系" in x and ("品牌A" in x or "品牌B" in x) for x in flags), "建议里提到虚构的合作品牌，照样会标「注意甲方关系」")
faq = B["mine"]["反复被问的问题"]["items"]
by_cid = {c["cid"]: c for c in allc}
check(len(faq) >= 5 and all(i["draft"] and i["examples"] for i in faq) and sum(1 for i in faq if i["cid"]) >= 4
      and all(by_cid[i["cid"]]["is_q"] and not by_cid[i["cid"]]["my_reply"] and i["item_id"] in cms for i in faq if i["cid"])
      and any("待核实" in i["draft"] for i in faq), "我的观众：反复被问的问题带回复草稿，「拿去回复」对得上一条真的还没回的提问")
check(len(B["mine"]["商单和自己选题的评论反馈"]["items"]) == 2 and len(B["mine"]["粉丝增长和发片的关系"]["items"]) == 8
      and B["mine"]["每条作品的评论"]["rows"][0]["n"] > 30 and full["mine"]["blocks"][0]["title"] == "观众画像", "我的观众：画像、每条作品的评论、商单和自己选题的对比、粉丝增长")
check(len(B["pulse"]["各大类今天的点赞量"]["rows"]) == 10 and "和上一次比" in B["pulse"] and len(B["pulse"]["今天的注意力在哪"]["items"]) >= 5
      and all(i["vids"] for i in B["pulse"]["今天的注意力在哪"]["items"]) and len(full["pulse"]["videos"]) == 20, "大盘风向：十个大类的点赞量、今天的热点、和上一次比")
bt = [b.get("title") for b in full["bench"]["blocks"]]
check(bt[:3] == ["它们的共同点", "它们的不同", "它们都没讲透的空档"] and bt.count("结构") == 2 and bt.count("评论区在聊什么") == 2
      and bt.count("你可以怎么做出差异化") == 2 and len(full["bench"]["videos"]) == 2, "对标分析：两条视频各自的拆解，加上放在一起的对比")
check(all(r["blocks"][-1] == {"t": "note", "text": server.DEMO_NOTE} and r["models"] == server.DEMO_MODEL and r["ai_calls"] >= 1 and r["cost"] is not None
          and all(v["cover"] == "" and v["link"] == "" for v in r["videos"].values()) for r in full.values()),
      "每份演示报告末尾都写明是虚构的，模型一栏是「演示数据」；视频没有封面、没有链接（这些作品并不存在）")
br = server.api_brief({})
check(len(br["reports"]) == 4 and all(r["report"] and (r["report"]["suggestions"] or r["report"]["points"]) for r in br["reports"]) and br["ai_ready"],
      "看板下半截的「今日要点」：四类分析都有要点")
md = {k: server.api_an_report_export({"id": r["id"]})["markdown"] for k, r in full.items()}
check(all(md[k].startswith("# " + server.AN_KINDS[k] + "：") and "- 类型：" + server.AN_KINDS[k] in md[k] and server.DEMO_NOTE in md[k] for k in md)
      and "回复草稿" in md["mine"] and "⚠️ 涉及合作品牌" in md["radar"] and not any(w in "".join(md.values()) for w in ("我的账号", "注意力雷达")),
      "四份报告都能导出 Markdown，标题和类型是现在的页面名")
s1 = server.api_search({"kind": "video", "q": "随便搜点什么"})
s2 = server.api_search({"kind": "video", "q": "随便搜点什么", "cursor": str(s1["cursor"]), "search_id": s1["search_id"]})
check(len(s1["items"]) == 12 and s1["has_more"] and len(s2["items"]) == 8 and not s2["has_more"] and s1["demo"] is True
      and all(i["cover"] == "" and i["link"] == "" and i["avatar"] == "" for i in s1["items"] + s2["items"])
      and len(server.api_search({"kind": "users", "q": "x"})["items"]) == 4 and server.api_search({"kind": "image-text", "q": "x"})["items"][0]["kind"] == "note"
      and server.api_ideas({})["history"][0]["q"] in ("x", "随便搜点什么") and server.api_search({"kind": "video", "q": ""})[0] == 400,
      "搜索：不调接口，给的是那批虚构的视频 / 账号，能翻页，照样记进「最近搜过」；参数不对照样拒绝")
vt, vt2 = server.api_videotext({"id": V1}), server.api_videotext({"id": ideas["ideas"][-1]["vid"], "fresh": "1"})
vcm = server.api_videocomments({"id": "2000000000000000019"})
check(vt["chars"] > 200 and vt["cached"] and vt2["chars"] > 20 and vt2["cached"] is None and vt2["demo"] is True and len(vcm["comments"]) >= 10 and vcm["demo"] is True,
      "文字稿和「看评论」：不调接口，给预置的或者现编的")
wf_draft = server.api_workflow_draft({"topic": "演示选题", "markdown": "演示草稿", "planned_on": "2030-01-01"})
ARGS = {"/api/comments": {"item": works[0]["item_id"]}, "/api/search": {"kind": "video", "q": "口播"}, "/api/videotext": {"id": V1},
        "/api/videocomments": {"id": V1}, "/api/insights": {"days": "7", "topic": "钱和积分"}, "/api/analysis": {"id": V2, "set": "mine"},
        "/api/analysis/export": {"id": V1}, "/api/an/reports": {"kind": "radar"}, "/api/an/report": {"id": str(full["radar"]["id"])},
        "/api/an/report/export": {"id": str(full["bench"]["id"])}, "/api/workflow/export": {"id": str(wf_draft["id"])}}
bad = [p for p, fn in server.GET_ROUTES.items() if isinstance(fn(ARGS.get(p, {})), tuple)]
check(not bad and len(server.GET_ROUTES) == 21 and not TRIPS, "把 21 个读接口挨个调一遍：全都正常返回，一次 CLI、一次外部请求都没有")

# ------------------------------------------------------------------ 3. 写操作
print("3. 网页上的写操作：不会真的发出去，只改演示数据或者回一句「演示模式：……」")
item = works[0]["item_id"]
target = next(c for c in cms[item] if c["is_q"] and not c["my_reply"])
body = {"item": item, "cid": target["cid"], "text": "演示里回一句 [耶]"}
check(server.api_reply(body)[0] == 400 and server.api_reply({**body, "text": " ", "confirmed": True})[0] == 400
      and server.api_reply({**body, "text": "字" * 301, "confirmed": True})[0] == 400 and server.q1("SELECT COUNT(*) AS n FROM sent")["n"] == 3,
      "回复：没在网页里确认、内容是空的、超过 300 字，照样被拒绝")
r = server.api_reply({**body, "confirmed": True})
check(r["status"] == "submitted" and r["demo"] is True and r["message"].startswith("演示模式：") and "没有真的发" in r["message"] and not TRIPS,
      "确认后「发送」：没调 CLI，回的是「演示模式：没有真的发到抖音，只在演示数据里记了一笔」")
check(server.api_reply({**body, "confirmed": True})[0] == 409, "同一句话 24 小时内再发一次，照样被拦")
time.sleep(0.4)
after = {c["cid"]: c for c in server.api_comments({"item": item})["comments"]}
check(after[target["cid"]]["my_reply"] == body["text"] and server.api_state({})["sent"][0]["status"] == "verified" and not TRIPS,
      "这条回复只记在演示数据里：评论显示「你回过」，过一会儿标成已核对")
n0, t0_, p0 = len(after), server.q1("SELECT total FROM works WHERE item_id=?", (item,))["total"], works[0]["polled"]
rf = server.api_refresh({"what": "item", "item": item})
w1 = [w for w in server.api_state({})["works"] if w["item_id"] == item][0]
check(rf == {"ok": True, "demo": True} and w1["stored"] == n0 + 1 and w1["total"] == t0_ + 1 and w1["polled"] > p0 and w1["status"]["state"] == "done"
      and server.api_refresh({"what": "all"})["ok"] and server.api_refresh({"what": "nope"})[0] == 400 and not server.FORCE and not server.FORCE_ITEMS and not TRIPS,
      "「重新拉评论」：不调 CLI，当场来一条虚构的新评论；没有往真的刷新队列里塞任何东西")
blocked = [server.api_auth_begin({}), server.api_auth_complete({}), server.api_voice_preview({}), server.api_settings_ai({"key": "sk-" + "a" * 30}),
           server.api_settings_ai({"clear": True}), server.api_settings_ai_test({})]
check(all(c == 409 and d["demo"] is True and d["message"].startswith("演示模式：") for c, d in blocked) and not os.path.exists(server.secrets_path()) and not TRIPS,
      "扫码登录、试听音色、存 key、清 key、测试连接：都回一句「演示模式：……」，什么都没做，key 也没落盘")
check(server.api_settings_save({"positioning": "改一下定位"})["settings"]["positioning"] == "改一下定位" and server.api_label({"item": item, "label": "换个名字"})["ok"]
      and server.api_snippet({"text": "演示里加一条常用回复"})["ok"] and server.api_followup({"cid": target["cid"], "item": item})["ok"],
      "只动本机数据的操作（改定位、改作品名、加常用回复、标待跟进）照常能用，改的是演示数据")
snaps = lambda: server.q1("SELECT COUNT(*) AS n FROM vc_snapshots")["n"]  # noqa: E731
n1 = snaps()
c1 = server.api_analysis_start({"id": V1})
c2 = server.api_analysis_start({"id": "2000000000000000007", "title": "演示里新分析的一条"})
c3 = server.api_analysis_start({"id": V1, "fresh": True})
c4 = server.api_analysis_start({"input": "看看这个 https://v.douyin.com/abcdEFG/ 复制此链接"})
check(c1 == {"vid": V1, "cached": True} and c2["started"] and c2["demo"] and c3["started"] and snaps() == n1 + 2 and c4[0] == 400 and "不联网" in c4[1]["message"]
      and server.api_analysis({"id": "2000000000000000007"})["snapshot"]["title"] == "演示里新分析的一条" and not server.VC_JOBS and not TRIPS,
      "「分析评论区」「重新拉评论」：不调 CLI，现编一份快照；短链接不去解析（那要联网）")
a1, a2 = server.api_analysis_ai({"id": "2000000000000000007"}), server.api_analysis_ai({"id": "2000000000000000007"})
check(a1["cached"] is False and a1["demo"] is True and a1["ai"]["model"] == server.DEMO_MODEL and a2["cached"] is True and server.api_analysis_ai({"id": "1"})[0] == 400
      and not TRIPS, "「AI 总结」：不调 DeepSeek，给一份拼出来的示例，第二次直接用存下的")
est = server.api_an_estimate({"kind": "radar", "params": {"keywords": "随便一个赛道", "days": 1, "n": 60}})
check(est["demo"] is True and est["params"] == server.DEMO_PARAMS["radar"] and est["estimate"]["notes"][0] == server.DEMO_EST_NOTE and est["estimate"]["cli"] == 0
      and server.api_an_estimate({"kind": "radar", "params": {"keywords": ""}})[0] == 400, "估算：第一条说明就写清楚演示里不管填什么都是预置数据、不花钱")
check(server.api_an_start({"kind": "radar", "params": {"keywords": "x"}})[0] == 400, "开始分析：没确认过估算照样不让开始")
before = {k: len(v) for k, v in reps.items()}
ids = {}
server.DEMO_STEP = 0.15       # 让头一个任务慢一点，好看到「排满了」
for kind, params in (("radar", {"keywords": "随便一个赛道"}), ("mine", {}), ("pulse", {})):
    ids[kind] = server.api_an_start({"kind": kind, "params": params, "confirmed": True})["task"]["id"]
full3 = server.api_an_start({"kind": "bench", "params": {"vids": [V1]}, "confirmed": True})
server.DEMO_STEP = 0
check(full3[0] == 409 and wait_tasks(), "一次最多排 3 个分析，演示里也一样；排着的都能跑完")
ids["bench"] = server.api_an_start({"kind": "bench", "params": {"vids": ["2000000000000000009"]}, "confirmed": True})["task"]["id"]
wait_tasks()
rows = {k: dict(server.q1("SELECT * FROM an_tasks WHERE id=?", (i,))) for k, i in ids.items()}
after_n = {k: len(server.api_an_reports({"kind": k})["reports"]) for k in server.AN_KINDS}
check(all(r["state"] == "done" and r["cli_calls"] == 0 and r["ai_calls"] >= 1 and r["report_id"] for r in rows.values()) and rows["bench"]["ai_calls"] == 3
      and all(after_n[k] == before[k] + 1 for k in before) and not TRIPS,
      "点「开始分析」：四种都能跑完、各多出一份报告；抖音接口 0 次，「AI」那几步用的是预置结果，没调 DeepSeek")
new = server.api_an_report({"id": rows["radar"]["report_id"]})
check(new["title"] == full["radar"]["title"] and new["params"] == server.DEMO_PARAMS["radar"] and new["models"] == server.DEMO_MODEL
      and new["blocks"][-1]["text"] == server.DEMO_NOTE and [b["t"] for b in new["blocks"]] == [b["t"] for b in full["radar"]["blocks"]],
      "新跑出来的报告和预置的是同一套虚构内容（不管填了什么关键词），末尾同样写明是虚构的")
server.DEMO_STEP = 0.3
tid = server.api_an_start({"kind": "mine", "params": {}, "confirmed": True})["task"]["id"]
time.sleep(0.1)
live = server.api_an_tasks({})["live"]
server.api_an_cancel({"id": tid})
wait_tasks()
server.DEMO_STEP = 0
check(live and live[0]["state"] == "running" and live[0]["step"] == 1 and server.q1("SELECT state, report_id FROM an_tasks WHERE id=?", (tid,))[:] == ("cancelled", None),
      "演示里跑分析也能看到进度、也能取消")
server.api_idea({"add": {"id": "2000000000000000012", "kind": "video", "title": "演示里收藏一条"}, "keyword": "x"})
check(server.q1("SELECT link, cover FROM ideas WHERE vid='2000000000000000012'")[:] == ("", ""), "演示里收藏视频：不给它编一个打不开的链接")
check(not TRIPS and DB_OPENED == [os.path.realpath(server.DB_PATH)], "到这里为止：CLI 0 次，子进程 0 个，DeepSeek 0 次，外网 0 次，数据库只开过临时的那一个")

# ------------------------------------------------------------------ 4. 模拟器
print("4. 模拟器：每隔几十秒来一条新评论、粉丝数动一下（只改演示数据）")
s0 = server.api_state({})
rows0 = server.q1("SELECT COUNT(*) AS n FROM followers")["n"]
c0 = server.q1("SELECT COUNT(*) AS n FROM comments")["n"]
for name in server.TASK_ORDER:
    server.POLL[name]["done"] = time.time() - 4000
for _ in range(12):
    server.demo_tick()
s1_ = server.api_state({})
hot = set(server.recent_items()[:server.HOT_WORKS])
grew = {w["item_id"]: w["total"] - [x for x in s0["works"] if x["item_id"] == w["item_id"]][0]["total"] for w in s1_["works"]}
check(s1_["followers"]["current"] != s0["followers"]["current"] and abs(s1_["followers"]["current"] - s0["followers"]["current"]) <= 36
      and server.q1("SELECT COUNT(*) AS n FROM followers")["n"] <= rows0 + 2, "走 12 步：粉丝数动了（每步最多 3 个），曲线上只多一两个点，不会越攒越密")
check(server.q1("SELECT COUNT(*) AS n FROM comments")["n"] == c0 + 12 and sum(grew.values()) == 12 and {k for k, v in grew.items() if v} <= hot
      and all(w["polled"] >= s0["now"] for w in s1_["works"] if w["item_id"] in hot and grew[w["item_id"]])
      and sum(w["new"] for w in s1_["works"]) >= sum(w["new"] for w in s0["works"]) + 12,
      "来了 12 条新评论，都落在最近两条作品上；评论数和「拉取时间」跟着变，网页会把它们当成新来的")
check(all(st_["last"] > time.time() - 5 for st_ in s1_["poll"]["tasks"].values()) and not TRIPS, "各项的「上次同步」跟着挪到现在；全程没调任何接口")
server.DEMO_LIVE_KEEP = 5
for _ in range(8):
    server.demo_tick()
check(server.q1("SELECT COUNT(*) AS n FROM comments WHERE uid LIKE 'demo-live-%'")["n"] == 5, "模拟器加进来的评论有上限，开几天也不会越攒越多")
src = open(os.path.join(PROJECT, "server.py"), encoding="utf-8").read()
check(server.INTERVALS == {"auth": 300, "profile": 1800, "followers": 600, "works": 1800, "comments": 360, "myreplies": 600, "avatar": 3600}
      and not re.search(r"INTERVALS\[[^\]]+\]\s*=[^=]", src) and "INTERVALS.update" not in src and st["poll"]["tasks"]["comments"]["every"] == 360,
      "真的自动刷新间隔一个都没动；演示的节拍是另外的常量 DEMO_TICK")
tree = ast.parse(src)
fn = {n.name: n for n in ast.walk(tree) if isinstance(n, ast.FunctionDef)}
reply_src = ast.get_source_segment(src, fn["api_reply"])
first = fn["api_reply"].body[0]
check(isinstance(first, ast.If) and ast.get_source_segment(src, first.test) == "DEMO" and "return demo_reply(b)" in ast.get_source_segment(src, first)
      and all(k in reply_src for k in ('if not b.get("confirmed")', "now - 86400", "with SEND_LOCK", "target=verify_reply", '"--yes"]'))
      and "GATE" not in ast.get_source_segment(src, fn["demo_reply"]) and "run_cli" not in ast.get_source_segment(src, fn["demo_reply"]),
      "回复的三层保护原样都在；演示模式只是在它最前面多了一道判断，演示那条路里根本没有调 CLI 的代码")
demo_fns = "".join(ast.get_source_segment(src, n) for name, n in fn.items() if name.startswith("demo_"))
check(not any(k in demo_fns for k in ("GATE.", "run_cli(", "subprocess.", "urlopen", "deepseek_post(", "ai_chat(", "http.client", "socket."))
      and ast.get_source_segment(src, fn["main"]).count("target=poller") == 1 and "else:" in ast.get_source_segment(src, fn["main"]),
      "演示模式的代码里没有任何调 CLI、起子进程、发请求的写法；演示时也不启动真的后台刷新")

# ------------------------------------------------------------------ 5. HTTP
print("5. 演示模式下的安全设置和平时完全一样")
srv = server.DashServer(("127.0.0.1", 0), server.Handler)
port = srv.server_address[1]
threading.Thread(target=srv.serve_forever, daemon=True).start()


def web(path, method="GET", headers=None, body=None, port_=None):
    conn = http.client.HTTPConnection("127.0.0.1", port_ or port, timeout=10)
    try:
        h = dict(headers or {})
        data = None
        if body is not None:
            data = json.dumps(body).encode("utf-8")
            h["Content-Type"] = "application/json"
        conn.request(method, path, body=data, headers=h)
        resp = conn.getresponse()
        return resp.status, dict(resp.getheaders()), resp.read().decode("utf-8", "replace")
    finally:
        conn.close()


T = {"X-Dash-Token": server.TOKEN}
code, hdr, html = web("/")
check(code == 200 and server.TOKEN in html and "script-src 'self'" in hdr.get("Content-Security-Policy", "") and "frame-ancestors 'none'" in hdr["Content-Security-Policy"]
      and hdr.get("X-Frame-Options") == "DENY" and hdr.get("X-Content-Type-Options") == "nosniff" and server.HOST == "127.0.0.1"
      and srv.server_address[0] == "127.0.0.1", "只听 127.0.0.1；首页带令牌、内容安全策略、不许被套框")
check(web("/api/state")[0] == 403 and web("/api/state?token=" + server.TOKEN)[0] == 403 and web("/api/state", headers={"X-Dash-Token": "x" * 32})[0] == 403
      and web("/api/state", headers={**T, "Host": "evil.example.com"})[0] == 403, "读接口：不带令牌、令牌放网址里、令牌不对、Host 不是本机，都是 403")
code, hdr, text = web("/api/state", headers=T)
check(code == 200 and json.loads(text)["demo"] is True and "script-src 'self'" in hdr.get("Content-Security-Policy", ""), "带令牌才拿得到数据，里面带 demo: true")
check(web("/api/reply", "POST", {}, {"item": item, "cid": target["cid"], "text": "x", "confirmed": True})[0] == 403
      and web("/api/reply", "POST", {**T, "Origin": "https://evil.example.com"}, {"item": item, "cid": target["cid"], "text": "x", "confirmed": True})[0] == 403
      and web("/api/refresh", "POST", {**T, "Origin": "https://evil.example.com"}, {"what": "all"})[0] == 403
      and web("/api/reply", "POST", T, {"item": item, "cid": target["cid"], "text": "走 HTTP 回一句"})[0] == 400,
      "写接口：不带令牌、来源不对都是 403；带了令牌但没确认的回复还是 400")
code, _h, text = web("/api/auth/begin", "POST", T, {})
check(code == 409 and json.loads(text) == {"message": "演示模式：不用登录，也不会去调抖音 CLI", "demo": True}, "被拦下的操作走 HTTP 回的是 409 + 一句「演示模式：……」+ demo: true")
check(web("/static/../server.py")[0] == 404 and web("/static/app.js")[0] == 200, "静态文件照旧只给 static 里的")
srv.shutdown()
srv.server_close()
check(not TRIPS, "HTTP 这一轮也没有任何 CLI / 外部请求")

# ------------------------------------------------------------------ 6. 数据本身
print("6. 演示数据里没有真人、真账号、真作品、品牌名，也没有任何外部地址")
blob = db_text()
consts = json.dumps([v for k, v in vars(server).items() if k.startswith("DEMO_") and isinstance(v, (str, list, dict, tuple))], ensure_ascii=False, default=str)
# 设置里那两个模型名是工具自己的配置，不是演示内容，扫描前拿掉
scan = (blob + "\n" + consts).replace(server.SETTINGS_DEFAULT["model_fast"], "").replace(server.SETTINGS_DEFAULT["model_deep"], "")
check(len(blob) > 100000 and fp_hits("用 " + "Deep" + "Seek" + " 写一段", BRAND_FP) and not fp_hits("用品牌A 写一段", BRAND_FP), "（先验一下扫描器：真的品牌名抓得到，「品牌A」不会误报）")
hits = fp_hits(scan, BRAND_FP)
check(not hits, "演示数据库里所有的字，加上代码里的演示常量：一百多个常见品牌、平台、公众人物的名字一个都没出现" + ("：" + "、".join(sorted(set(hits))[:5]) if hits else ""))
check(set(re.findall(r"品牌[A-Za-z]", scan)) == {"品牌A", "品牌B"} and "http" not in scan.lower() and "www." not in scan.lower()
      and not re.search(r"\.(?:jpe?g|png|webp|gif|mp4)\b", scan.lower()), "提到品牌的地方只用「品牌A」「品牌B」；没有任何网址、图片、视频地址")
long_ids = set(re.findall(r"(?<!\d)\d{15,22}(?!\d)", scan))
check(long_ids and all(re.fullmatch(r"[123]\d{18}", i) for i in long_ids)
      and all(w["item_id"].startswith("1") for w in works) and all(c["cid"].startswith("3") for c in allc) and all(v.startswith("2") for v in full["radar"]["videos"]),
      "所有的作品 ID、评论 ID 都是 1 / 2 / 3 开头的 19 位编号：一看就是编的，不会撞上真的作品")
nicks = {c["nick"] for c in allc if not c["is_me"]}
check(server.DEMO_NICK == "示例博主" and {c["nick"] for c in allc if c["is_me"]} == {"示例博主"} and len(nicks) > 60
      and not any(server.DEMO_NICK in n for n in nicks), "账号昵称是「示例博主」；评论者的昵称是拿两组词拼出来的")
m = re.search(r"^PRIVATE_FP = (\{.*\})$", open(os.path.join(PROJECT, "tests", "offline_test.py"), encoding="utf-8").read(), re.M)
if m:
    private = ast.literal_eval(m.group(1))
    me_src = open(os.path.abspath(__file__), encoding="utf-8").read()
    bat_src = open(os.path.join(PROJECT, "启动看板.bat"), encoding="utf-8").read()
    check(not fp_hits(scan, private) and not fp_hits(me_src, private) and not fp_hits(bat_src, private),
          "离线测试里那份「个人信息指纹」拿来扫演示数据、这份测试和 Windows 启动脚本：都没有命中")
else:
    print("  （offline_test.py 里没找到个人信息指纹，这一项跳过）")

# ------------------------------------------------------------------ 7. Windows
print("7. Windows 兼容（这台机器上能离线验证的部分）")
bat_path = os.path.join(PROJECT, "启动看板.bat")
raw = open(bat_path, "rb").read()
bat = raw.decode("utf-8")
lines = bat.split("\r\n")
check(not raw.startswith(b"\xef\xbb\xbf") and raw.count(b"\n") == raw.count(b"\r\n") > 20 and raw.endswith(b"\r\n") and b"\t" not in raw,
      "启动看板.bat：UTF-8 不带 BOM，全部是 CRLF 换行")
check(lines[0] == "@echo off" and lines[1] == "chcp 65001 >nul" and all(ord(ch) < 128 for ch in lines[0] + lines[1]) and 'pushd "%~dp0"' in lines[:5],
      "头两行是纯英文，先把终端切成 UTF-8，再进到脚本自己所在的文件夹（中文路径、带空格的路径都行）")
finder = 'cscript.exe //nologo "%~dp0start-workbench-hidden.vbs" --find-console'
check(finder in bat and '"%PY%" -IB server.py --open --workbench-browser %*' in bat and "goto nopython" in bat,
      "使用共享 Python 探测脚本；找到后用隔离模式启动 server.py 并打开浏览器")
tail = bat[bat.index(":nopython"):]
check("https://www.python.org/downloads/" in tail and "Add python.exe to PATH" in tail and "pause" in tail and "没找到 Python" in tail
      and "pause" in bat[:bat.index(":nopython")] and not re.search(r"(?im)^\s*(del|rd|rmdir|erase|format|reg|powershell|curl|start)\b", bat),
      "找不到 Python 时用中文说清楚去哪装；启动失败时窗口不会一闪就没；脚本里没有删除、下载、改注册表之类的命令")
check("server.py 启动时自己会查端口" in bat and "port_in_use(PORT)" in ast.get_source_segment(src, fn["main"])
      and "except OSError" in ast.get_source_segment(src, fn["main"]) and server.DashServer.allow_reuse_address == (os.name != "nt")
      and server.DashServer.daemon_threads is True, "已经开着时再启动：不开第二个，只把浏览器再打开一次（端口检查 + 占不上端口时同样处理）")
calls = [n for n in ast.walk(tree) if isinstance(n, ast.Call)]
opens = [c for c in calls if (isinstance(c.func, ast.Name) and c.func.id == "open")
         or (isinstance(c.func, ast.Attribute) and c.func.attr == "fdopen")]
ok_open = lambda c: any(k.arg == "encoding" for k in c.keywords) or any(isinstance(a, ast.Constant) and isinstance(a.value, str) and "b" in a.value for a in c.args[1:2])  # noqa: E731
check(len(opens) >= 5 and all(ok_open(c) for c in opens), "server.py 里每一处读写文件，要么写明 encoding=\"utf-8\"，要么是二进制方式（Windows 默认编码是 GBK）")
runs = [c for c in calls if isinstance(c.func, ast.Attribute) and c.func.attr == "run" and isinstance(c.func.value, ast.Name) and c.func.value.id == "subprocess"]
kw_names = lambda c: {k.arg for k in c.keywords}  # noqa: E731
check(len(runs) == 5 and all("creationflags" in kw_names(c) or None in kw_names(c) for c in runs) and '"creationflags": NO_WINDOW' in src
      and not any(kw_names(c) & {"text", "universal_newlines", "shell"} for c in runs) and "Popen" not in src and "os.system" not in src and "os.popen" not in src,
      "server.py 里起子进程只有 5 处，都带「不弹黑窗口」的标志，都不交给系统默认编码去解读输出，没有一处走 shell")
check(server.IS_WIN == (os.name == "nt") and (server.NO_WINDOW == 0) == (os.name != "nt"), "「不弹黑窗口」的标志只在 Windows 上有值，别的系统是 0")
check(server.decode_out("中文 ✓".encode("utf-8")) == "中文 ✓" and isinstance(server.decode_out("中文".encode("gbk")), str) and server.decode_out(b"") == ""
      and server.decode_out(None) == "" and server.parse_json('提示\r\n{"ok": true, "data": {"x": "中文"}}\r\n') == {"ok": True, "data": {"x": "中文"}},
      "子进程的输出：UTF-8 的正常读，GBK 的也不会抛异常；带 Windows 换行的 JSON 照样认得")
server.DEMO = False            # 下面几项测的是正常模式下 run_cli 的出错处理：子进程调用换成假的，不会真跑
fake = {"exc": None, "out": b""}


def fake_run(cmd, **kw):
    fake["kw"] = kw
    if fake["exc"]:
        raise fake["exc"]
    return subprocess.CompletedProcess(cmd, 0, fake["out"], b"")


subprocess.run = fake_run
fake["exc"] = OSError(193, "%1 is not a valid Win32 application")
broken = server.run_cli(["auth", "status"], 5)
fake["exc"] = FileNotFoundError(2, "No such file")
missing = server.run_cli(["auth", "status"], 5)
fake["exc"], fake["out"] = None, '警告：有新版本\r\n{"ok": true, "data": {"result": {"err_no": 0, "data": {"n": "中文"}}}}\r\n'.encode("utf-8")
good = server.run_cli(["user", "profile"], 5)
fake["out"] = '{"ok": true, "data": {"result": {"err_no": 0, "data": {"n": "中文"}}}}'.encode("gbk")
gbk = server.run_cli(["user", "profile"], 5)
check(broken["error"]["code"] == "CLI_BROKEN" and missing["error"]["code"] == "CLI_MISSING" and good["ok"] and server.body(good) == {"n": "中文"}
      and gbk["ok"] is True and fake["kw"].get("creationflags") == server.NO_WINDOW and "text" not in fake["kw"] and "encoding" not in fake["kw"],
      "调 CLI：文件在但跑不了（Windows 上常见）给一句人话不崩；输出按 UTF-8 读，中文不乱；GBK 的输出也不会让它崩")
server.SYS["cli_version"] = ""
fake["out"] = "douyin-open-cli 版本 0.1.2-beta\r\n".encode("utf-8")
server.load_cli_version()
check(server.SYS["cli_version"] == "0.1.2-beta", "读 CLI 版本号也走同一套解码")
real_win, real_env = server.IS_WIN, os.environ.get("LOCALAPPDATA")
wtmp = tempfile.mkdtemp(prefix="dd-demo-win-")
os.makedirs(os.path.join(wtmp, "douyin-open-cli", "bin"))
exe = os.path.join(wtmp, "douyin-open-cli", "bin", "douyin-open-cli.exe")
open(exe, "w", encoding="utf-8").close()
os.environ["LOCALAPPDATA"], server.IS_WIN = wtmp, True
found = server.find_cli()
server.IS_WIN = real_win
check(found == exe, "找 CLI：Windows 上先看 %LOCALAPPDATA%\\douyin-open-cli\\bin\\douyin-open-cli.exe，再看用户目录，最后查 PATH")
if real_env is None:
    os.environ.pop("LOCALAPPDATA", None)
else:
    os.environ["LOCALAPPDATA"] = real_env
subprocess.run = trip("subprocess.run（起子进程）")
server.DEMO = True
check((os.name == "nt" or (server.win_private_dir(tmp) is False and not TRIPS))
      and all(k in ast.get_source_segment(src, fn["win_private_dir"]) for k in ("whoami.exe", "icacls.exe", "/inheritance:r", "/grant:r", "S-1-5-18", "S-1-5-32-544", "/reset")),
      "data 文件夹的权限：非 Windows 上这一步什么都不做；Windows 上用系统自带的 whoami / icacls 收紧（这台机器只能核对写法）")
real_out = sys.stdout
buf = io.BytesIO()
gbk_out = io.TextIOWrapper(buf, encoding="gbk", errors="strict")     # 装成一个 GBK 的终端
sys.stdout = gbk_out
try:
    server.log("启动完成 ✓ 🎉")              # GBK 里没有这两个符号：以前会直接抛 UnicodeEncodeError
    survived = True
    server.safe_console()
    print("评论 ✓ 🎉 完成")
    gbk_out.flush()
except UnicodeError:
    survived = False
finally:
    sys.stdout = real_out
printed = buf.getvalue()
check(survived and "完成".encode("gbk") in printed and b"?" in printed, "往 GBK 的终端打字：碰到它没有的符号不再抛异常，换成 ? 照常往下走")

# ------------------------------------------------------------------ 8. 真的起一次
print("8. 真的用 --demo 起一次：启动、能访问、退出后临时文件夹不留")
with tempfile.TemporaryDirectory(dir=wtmp) as help_dir:
    script = shutil.copyfile(os.path.join(PROJECT, "server.py"), os.path.join(help_dir, "server.py"))
    help_proc = real_sub_run([sys.executable, "-IB", script, "--help", "--demo", "--open"],
                             capture_output=True, stdin=subprocess.DEVNULL, timeout=5,
                             env=dict(os.environ, DY_DASH_PORT="invalid"))
    check(help_proc.returncode == 0 and b"Usage:" in help_proc.stdout and os.listdir(help_dir) == ["server.py"],
          "--help 不加载配置、不打开浏览器、不启动服务，也不创建运行目录")
    failed = real_sub_run([sys.executable, "-IB", script], capture_output=True, timeout=5,
                          env=dict(os.environ, DY_DASH_PORT="invalid"))
    with open(os.path.join(help_dir, "runtime", "logs", "server-fatal.log"), encoding="utf-8") as f:
        check(failed.returncode != 0 and b"ValueError" in failed.stderr and "ValueError" in f.read(),
              "启动异常保留在控制台，并写入项目内 runtime/logs")
with open(os.path.join(PROJECT, "start-workbench.bat"), "rb") as f:
    starter = f.read()
with open(os.path.join(PROJECT, "启动工作台.bat"), "rb") as f:
    alias = f.read()
check(all(s.isascii() and s.count(b"\n") == s.count(b"\r\n") for s in (starter, alias))
      and b'call "%~dp0start-workbench.bat" %*' in alias and b'"%~dp0server.py" --open %*' in starter
      and finder.encode("ascii") in starter and b'"%PY%" -IB' in starter
      and b"--help" not in starter and b"pause" in starter and b'%~dp0runtime\\tmp' in starter,
      "中英文启动脚本共用 ASCII 入口，使用项目内临时目录，直接启动并在异常退出时保留错误")
hidden = Path(PROJECT, "start-workbench-hidden.vbs").read_text(encoding="ascii")
install = Path(PROJECT, "install-autostart.bat").read_text(encoding="ascii")
uninstall = Path(PROJECT, "uninstall-autostart.bat").read_text(encoding="ascii")
run_key = r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run"
check("pythonw.exe" in hidden and "--background" in hidden and "--open" not in hidden
      and 'env("DY_DASH_PORT") = "8790"' in hidden and 'env("TEMP") = runtime' in hidden
      and f'reg.exe add "{run_key}" /v "machao-CreatorTool"' in install
      and "%~dp0start-workbench-hidden.vbs" in install
      and f'reg.exe delete "{run_key}" /v "machao-CreatorTool"' in uninstall,
      "静默启动使用 pythonw，安装和移除脚本只管理当前用户的自启项")
discovery = hidden[hidden.index("Function FindPython"):hidden.index("Function FromPyLauncher")]
check(discovery.index('Split(env("PATH")') < discovery.index("FromPyLauncher(") < discovery.index("FromRegistry(")
      and '"D:"' not in discovery and r'"\WindowsApps\"' in hidden and "sys.version_info >= (3, 9)" in hidden
      and " -3 -IBS -c " in hidden and "sys.executable" in hidden
      and 'fso.BuildPath(env("TEMP"), fso.GetTempName)' in hidden
      and "Array(&H80000001, &H80000002)" in discovery and r'"Software\Python\PythonCore"' in discovery
      and '"WindowedExecutablePath"' in hidden and '"ExecutablePath"' in hidden and '"\InstallPath"' in hidden,
      "PATH 支持现有 C 盘解释器并跳过商店占位程序，随后查 py -3 和用户/全机 PythonCore 注册表")
probe = socket.socket()
probe.bind(("127.0.0.1", 0))
free = probe.getsockname()[1]
probe.close()
outside_tmp = os.path.join(wtmp, "system-temp")
os.makedirs(outside_tmp)
env = dict(os.environ, DY_DASH_PORT=str(free), PYTHONIOENCODING="utf-8",
           TEMP=outside_tmp, TMP=outside_tmp, TMPDIR=outside_tmp, SQLITE_TMPDIR=outside_tmp,
           PYTHONPYCACHEPREFIX=outside_tmp, PYTHONDONTWRITEBYTECODE="0")
proc = real_popen([sys.executable, "-I", os.path.join(PROJECT, "server.py"), "--demo"], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, env=env, cwd=PROJECT)
out_lines = []
threading.Thread(target=lambda: [out_lines.append(server.decode_out(line)) for line in proc.stdout], daemon=True).start()
t0 = time.time()
while time.time() - t0 < 20 and not any(f":{free}/" in line for line in out_lines):
    time.sleep(0.05)
try:
    code, hdr, html = web("/", port_=free)
    tok = re.search(r'name="dash-token" content="([^"]+)"', html).group(1)
    code2, _h, text = web("/api/state", headers={"X-Dash-Token": tok}, port_=free)
    remote = json.loads(text)
    out_text = "".join(out_lines)
    demo_dir = re.search(r"临时文件夹 (.*dy-dash-demo-\S+)", out_text)
    demo_dir = demo_dir.group(1) if demo_dir else ""
    check(code == 200 and code2 == 200 and remote["demo"] is True and remote["me"]["nickname"] == "示例博主" and len(remote["works"]) == 5
          and "演示" in out_text and "虚构" in out_text and os.path.isdir(demo_dir)
          and os.path.dirname(os.path.realpath(demo_dir)) == os.path.realpath(os.path.join(PROJECT, "runtime", "tmp"))
          and os.path.realpath(demo_dir) != REAL_DATA and not os.listdir(outside_tmp),
          "演示正常打开；系统 TEMP 指向项目外时，演示数据库仍只写到项目的 runtime/tmp")
finally:
    proc.terminate()          # 相当于 kill：演示模式接到这个信号会照 Ctrl+C 那样收场（Windows 上是直接结束进程）
    try:
        proc.wait(10)
    except subprocess.TimeoutExpired:
        proc.kill()
if os.name != "nt":
    check(proc.returncode == 0 and demo_dir and not os.path.exists(demo_dir), "被结束（或者按 Ctrl+C）时正常收场，临时文件夹自动删掉了")
else:
    print("  （Windows 上结束进程就是直接杀掉，「退出后删临时文件夹」这一项只在 macOS / Linux 上验）")

server.CONN.close()
for d in (tmp, wtmp):
    shutil.rmtree(d, ignore_errors=True)
print(f"\n全部通过：{OK} 项检查。真 CLI 0 次，DeepSeek 0 次，外部请求 0 次，没碰 data/。")
