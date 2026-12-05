"""In-memory bridge for a same-browser Creator Center tab. No browser credentials."""

import re
import threading
import time

from creator_data import CreatorData, CreatorError, display_count, numeric_id

KINDS = ("heartbeat", "user/info", "work_list", "overview", "comment/list")
ACTIVE_SECONDS = 90


class ExtensionFeed:
    def __init__(self):
        self.lock = threading.RLock()
        self.tabs = {}
        self.last_heartbeat = None

    def _active(self):
        now = time.time()
        self.tabs = {key: tab for key, tab in self.tabs.items() if now - tab["last_seen"] <= ACTIVE_SECONDS}
        return list(self.tabs.values())

    def current(self):
        tabs = self._active()
        return max(tabs, key=lambda t: (bool(t["account"] and not t["error"]), t["last_seen"]), default=None)

    def status(self):
        with self.lock:
            tab = self.current()
            connected = bool(self.last_heartbeat and time.time() - self.last_heartbeat <= ACTIVE_SECONDS)
            return {"connected": connected, "last_seen": self.last_heartbeat,
                    "logged_in": tab["logged_in"] if tab else None, "account_ready": bool(tab and tab["account"] and not tab["error"]),
                    "endpoints": dict(tab["endpoints"]) if tab else {}, "page": tab["page"] if tab else None,
                    "works": len(tab["works"]) if tab and tab["works"] is not None else None,
                    "comments": tab["comments_n"] if tab else 0, "message": tab["error"] if tab else ""}

    def accept(self, packet):
        kind, key, page, data = (packet.get(k) for k in ("kind", "session", "page", "data"))
        if (kind not in KINDS or not isinstance(key, str) or not re.fullmatch(r"[0-9a-f-]{36}", key)
                or not isinstance(page, str) or not re.fullmatch(r"/[\w./-]{0,150}", page, re.ASCII)
                or not isinstance(data, dict)):
            raise ValueError("扩展数据格式不正确")
        self._active()
        if key not in self.tabs and len(self.tabs) >= 12:
            self.tabs.pop(min(self.tabs, key=lambda k: self.tabs[k]["last_seen"]))
        tab = self.tabs.setdefault(key, {"page": page, "account": None, "logged_in": None, "endpoints": {},
                                        "works": None, "work_source": None, "comments": {}, "comments_n": 0,
                                        "followers": None, "stored_followers": None, "error": "", "last_seen": 0})
        tab.update(last_seen=time.time(), page=page)
        changes = set()
        if kind == "heartbeat":
            self.last_heartbeat = tab["last_seen"]
            login = data.get("logged_in")
            if type(login) is bool:
                tab["logged_in"] = login
            if login is False:
                tab.update(account=None, works=None, work_source=None, comments={}, comments_n=0,
                           followers=None, stored_followers=None, error="")
                return tab, changes
            followers = display_count(data.get("followers"))
            if followers is not None:
                tab["followers"] = followers
            works = data.get("works")
            if tab["work_source"] != "network" and isinstance(works, list) and works:
                visible = []
                for w in works[:20]:
                    if isinstance(w, dict) and isinstance(w.get("statistics"), dict):
                        stats = {k: display_count(w["statistics"].get(k)) for k in ("play_count", "digg_count", "comment_count")}
                        visible.append({"id": w.get("id"), "desc": w.get("desc"), "statistics": stats})
                rows = CreatorData.parse_works({"items": visible}) if visible else []
                if rows and rows != tab["works"]:
                    tab.update(works=rows, work_source="visible")
                    changes.add("works")
            # A DOM count supplements an identified account; it never identifies the account.
            if (followers is not None and followers != tab["stored_followers"] and
                    tab["account"] and tab["account"]["followers"] is None):
                changes.add("account")
            return tab, changes
        if data.get("status_code") not in (None, 0, "0"):
            raise ValueError("创作者中心未返回成功结果")
        if kind == "user/info":
            account = CreatorData.parse_account(data)
            if not account or len(account["id"]) > 160 or not re.fullmatch(r"[A-Za-z0-9_-]+", account["id"]):
                raise ValueError("账号编号无法识别")
            if tab["account"] and tab["account"]["id"] != account["id"]:
                tab.update(works=None, work_source=None, comments={}, comments_n=0,
                           followers=None, stored_followers=None, error="")
            tab.update(account=account, logged_in=True)
            changes.update(("account", "works", "comments"))
        elif kind == "work_list":
            rows = CreatorData.parse_works(data)
            if tab["works"] and tab["work_source"] == "network" and numeric_id(packet.get("cursor")) not in ("", "0"):
                known = {w["id"]: w for w in tab["works"]}
                known.update((w["id"], w) for w in rows)
                rows = list(known.values())[:20]
            tab.update(works=rows, work_source="network")
            changes.update(("works", "comments"))
        elif kind == "overview":
            tab["followers"] = display_count(data.get("follower_count"))
            if tab["account"] and tab["account"]["followers"] is None and tab["followers"] is not None:
                changes.add("account")
        else:
            item = numeric_id(packet.get("item"))
            if not item:
                raise ValueError("评论缺少所属作品编号")
            tab["comments"][item] = CreatorData.parse_comments(data)
            if len(tab["comments"]) > 20:
                del tab["comments"][next(iter(tab["comments"]))]
            changes.add("comments")
        tab["endpoints"][kind] = min(tab["endpoints"].get(kind, 0) + 1, 10000)
        return tab, changes
