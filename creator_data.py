"""Read-only, local Creator Center integration. Browser credentials stay in the browser."""

import base64
import hashlib
import json
import os
import re
import shutil
import socket
import struct
import subprocess
import sys
import threading
import time
from contextlib import contextmanager
from pathlib import Path
from urllib.parse import parse_qs, urlencode, urlsplit
from urllib.request import ProxyHandler, Request, build_opener

ORIGIN = "https://creator.douyin.com"
HOME = ORIGIN + "/creator-micro/home"
MANAGE = ORIGIN + "/creator-micro/content/manage"
WORKS = "/janus/douyin/creator/pc/work_list"
ACCOUNT = "/web/api/media/user/info/?aid=1128"
COMMENTS = "/janus/douyin/creator/pc/comment/list"
MAX_MESSAGE = 8 * 1024 * 1024


class CreatorError(Exception):
    def __init__(self, code, message):
        super().__init__(message)
        self.code = code


def browser_executable(configured=""):
    override = os.environ.get("DY_DASH_BROWSER_PATH", "").strip() or configured
    if override:
        path = Path(override)
        if not path.is_absolute() or not path.is_file() or (sys.platform == "win32" and path.suffix.lower() != ".exe"):
            raise CreatorError("BROWSER_PATH_INVALID", "浏览器路径无效，请在设置中填写本机浏览器的完整可执行文件路径")
        return str(path)
    roots = [Path(os.environ[key]) for key in ("ProgramFiles(x86)", "ProgramFiles", "LOCALAPPDATA")
             if os.environ.get(key)]
    if sys.platform == "win32":
        ego = "Citro Labs/ego lite/Application/ego.exe"
        for root in (Path("C:/Program Files"), Path("C:/Program Files (x86)"), *roots):
            path = root / ego
            if path.is_file():
                return str(path)
    for relative, names in (
        ("Microsoft/Edge/Application/msedge.exe", ("msedge.exe", "microsoft-edge")),
        ("Google/Chrome/Application/chrome.exe", ("chrome.exe", "google-chrome", "chromium")),
    ):
        if sys.platform == "darwin":
            name = "Microsoft Edge" if names[0] == "msedge.exe" else "Google Chrome"
            path = Path("/Applications") / (name + ".app") / "Contents" / "MacOS" / name
            if path.is_file():
                return str(path)
        for root in roots:
            path = root / relative
            if path.is_file():
                return str(path)
        for name in names:
            path = shutil.which(name)
            if path:
                return path
    raise CreatorError("BROWSER_MISSING", "没有找到 Ego Lite、Edge 或 Chrome，请在设置中填写浏览器路径")


@contextmanager
def cdp_connection(port, target):
    url = urlsplit(target)
    if (url.scheme, url.hostname, url.port) != ("ws", "127.0.0.1", port) or not re.fullmatch(
            r"/devtools/(page|browser)/[a-zA-Z0-9-]+", url.path):
        raise ValueError("Unexpected DevTools WebSocket")
    key = base64.b64encode(os.urandom(16)).decode("ascii")
    accept = base64.b64encode(hashlib.sha1((key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").encode()).digest())
    with socket.create_connection(("127.0.0.1", port), timeout=15) as sock, sock.makefile("rb") as stream:
        sock.sendall((f"GET {url.path} HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\n"
                      "Upgrade: websocket\r\nConnection: Upgrade\r\n"
                      f"Sec-WebSocket-Version: 13\r\nSec-WebSocket-Key: {key}\r\n\r\n").encode("ascii"))
        if not stream.readline(4096).startswith(b"HTTP/1.1 101 "):
            raise OSError("DevTools rejected WebSocket handshake")
        headers = {}
        for _ in range(32):
            line = stream.readline(4096)
            if line == b"\r\n":
                break
            name, value = line.split(b":", 1)
            headers[name.lower()] = value.strip()
        else:
            raise OSError("Malformed DevTools WebSocket handshake")
        if headers.get(b"sec-websocket-accept") != accept:
            raise OSError("Invalid DevTools WebSocket handshake")

        def send(opcode, data):
            size = len(data)
            length = (bytes([0x80 | size]) if size < 126 else b"\xfe" + struct.pack("!H", size)
                      if size < 65536 else b"\xff" + struct.pack("!Q", size))
            mask = os.urandom(4)
            sock.sendall(bytes([0x80 | opcode]) + length + mask +
                         bytes(b ^ mask[i % 4] for i, b in enumerate(data)))

        def read(n):
            data = stream.read(n)
            if len(data) != n:
                raise OSError("DevTools WebSocket disconnected")
            return data

        next_id = 0

        def command(method, params):
            nonlocal next_id
            next_id += 1
            send(1, json.dumps({"id": next_id, "method": method, "params": params}).encode())
            return next_id

        def receive(until):
            message = bytearray()
            while True:
                remaining = until - time.monotonic()
                if remaining <= 0:
                    raise TimeoutError("DevTools response timed out")
                sock.settimeout(remaining)
                flags, size = read(2)
                if size & 128 or flags & 0x70:
                    raise OSError("Invalid DevTools frame")
                size = struct.unpack("!H", read(2))[0] if size == 126 else struct.unpack("!Q", read(8))[0] if size == 127 else size
                if size + len(message) > MAX_MESSAGE:
                    raise OSError("DevTools response too large")
                data = read(size)
                opcode = flags & 15
                if opcode == 9:
                    send(10, data)
                    continue
                if opcode == 10:
                    continue
                if opcode not in (0, 1):
                    raise OSError("Unexpected DevTools frame")
                message.extend(data)
                if flags & 128:
                    return json.loads(message)

        yield command, receive


def cdp_call(port, target, method, params):
    with cdp_connection(port, target) as (send, receive):
        request = send(method, params)
        until = time.monotonic() + 15
        while True:
            packet = receive(until)
            if packet.get("id") == request:
                if packet.get("error"):
                    raise OSError("DevTools command failed")
                return packet.get("result") or {}


def endpoint_kind(url):
    u = urlsplit(url)
    if u.scheme != "https" or u.netloc != "creator.douyin.com":
        return None
    path = u.path.lower().rstrip("/")
    if re.search(r"/(?:work_list|aweme_list|works/list|work/list)$", path):
        return "work_list"
    if re.search(r"/(?:user/info|user_info|account/info)$", path):
        return "user/info"
    if re.search(r"/(?:comment/list|comment_list|comments/list)$", path):
        return "comment/list"
    if re.search(r"/(?:overview|data_overview|fans_overview|follower_overview)$", path):
        return "overview"
    return None


def creator_page(url):
    u = urlsplit(url)
    return u.scheme == "https" and u.netloc == "creator.douyin.com" and u.path.startswith("/creator-micro/")


VISIBLE_PAGE = r"""(async () => {
    if (location.origin !== 'https://creator.douyin.com') return {url: location.href};
    await new Promise(resolve => setTimeout(resolve, 2500));
    const shown = e => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden';
    const visible = sel => [...document.querySelectorAll(sel)].some(shown);
    const loggedIn = visible('button[class*="douyin-creator-master-button"], #douyin-creator-master-side-upload-wrap button');
    const login = visible('img[class*="qr"], [class*="qrcode"] img, [class*="qrcode"] canvas, img[aria-label="二维码"], iframe[src*="passport"]');
    const grab = (text, label) => (text.match(new RegExp(label + '\\s*[:：]?\\s*([\\d,.]+\\s*[万亿]?)')) || [])[1]?.trim();
    const cards = [...document.querySelectorAll("[class*='info-title-text'], [class*='info-title-operation']")].filter(shown).slice(0, 20);
    const work = cards.map(e => {
        const card = e.closest("[class*='video-card']") || e.parentElement;
        const text = card.innerText || '';
        const link = [...card.querySelectorAll('a[href]')].find(a => /(^|\.)douyin\.com$/.test(a.hostname) && /^\/(video|note)\/\d+$/.test(a.pathname));
        const id = card.dataset.awemeId || card.dataset.itemId || link?.pathname.split('/')[2];
        return {id, desc: e.innerText.trim().split('\n')[0], statistics: {
            play_count: grab(text, '播放'), digg_count: grab(text, '点赞'), comment_count: grab(text, '评论')}};
    });
    const links = [...document.querySelectorAll('a[href]')].filter(shown).filter(a => a.origin === location.origin &&
        /评论管理|互动管理|数据中心|粉丝数据|粉丝分析/.test(a.innerText)).slice(0, 12).map(a => ({
            url: a.href, kind: /评论管理|互动管理/.test(a.innerText) ? 'comments' : 'overview'
        }));
    const text = document.body?.innerText || '';
    if (location.pathname === '/creator-micro/content/manage' && work.length && work.length < 20 && !login) {
        const first = cards[0];
        let scroll = first.parentElement;
        while (scroll && !(scroll.scrollHeight > scroll.clientHeight && /auto|scroll/.test(getComputedStyle(scroll).overflowY))) {
            scroll = scroll.parentElement;
        }
        if (scroll) scroll.scrollTop = scroll.scrollHeight;
        else window.scrollTo(0, document.body.scrollHeight);
        await new Promise(resolve => setTimeout(resolve, 700));
    }
    return {url: location.href, loggedIn, login, work, links, followers: grab(text.slice(0, 3000), '粉丝(?:数)?')};
})()"""


def capture_page(port, target, page):
    responses, pending, bodies, dom = [], {}, {}, {}
    with cdp_connection(port, target) as (send, receive):
        until = time.monotonic() + 10
        for method in ("Network.enable", "Page.enable"):
            request = send(method, {})
            packet = receive(until)
            while packet.get("id") != request:
                packet = receive(until)
            if packet.get("error"):
                raise OSError("DevTools could not enable page capture")
        navigate = send("Page.navigate", {"url": page})
        evaluate = None
        while True:
            try:
                packet = receive(until)
            except TimeoutError:
                break
            event, args = packet.get("method"), packet.get("params") or {}
            request = packet.get("id")
            if request == navigate and (packet.get("error") or packet.get("result", {}).get("errorText")):
                raise CreatorError("PAGE_UNAVAILABLE", "专用浏览器无法打开创作者中心页面")
            if event == "Page.loadEventFired" and evaluate is None:
                evaluate = send("Runtime.evaluate", {"expression": VISIBLE_PAGE, "awaitPromise": True, "returnByValue": True})
            elif event == "Network.responseReceived":
                response = args.get("response") or {}
                url = response.get("url", "")
                kind = endpoint_kind(url)
                if kind and args.get("type") in ("Fetch", "XHR") and len(responses) < 40:
                    row = {"url": url, "kind": kind, "status": response.get("status"), "body": None}
                    pending[args["requestId"]] = row
                    responses.append(row)
            elif event == "Network.loadingFinished" and args.get("requestId") in pending:
                row = pending.pop(args["requestId"])
                bodies[send("Network.getResponseBody", {"requestId": args["requestId"]})] = row
            elif request in bodies:
                result = packet.get("result") or {}
                raw = result.get("body")
                try:
                    bodies[request]["body"] = json.loads(base64.b64decode(raw) if result.get("base64Encoded") else raw)
                except (TypeError, ValueError):
                    pass
                del bodies[request]
            elif evaluate is not None and request == evaluate:
                dom = packet.get("result", {}).get("result", {}).get("value") or {}
                until = min(until, time.monotonic() + 0.8)
    return responses, dom


def count(value):
    if type(value) is int and 0 <= value <= 2**63 - 1:
        return value
    if isinstance(value, str) and value.isascii() and value.isdecimal() and len(value) <= 18:
        return int(value)
    return None


def numeric_id(value):
    value = str(value or "")
    return value if value.isascii() and value.isdecimal() and len(value) <= 30 else ""


def display_count(value):
    match = re.fullmatch(r"([0-9]{1,18}(?:\.[0-9]{1,8})?)\s*([万亿]?)", str(value if value is not None else "").replace(",", ""))
    if not match:
        return None
    n, unit = match.groups()
    return int(float(n) * {"": 1, "万": 10_000, "亿": 100_000_000}[unit]) if unit else count(n)


def good_bodies(responses, *kinds):
    for row in responses:
        body = row["body"]
        if (row["kind"] in kinds and row["status"] == 200 and isinstance(body, dict)
                and body.get("status_code") in (0, "0", None)):
            yield body


class CreatorData:
    def __init__(self, profile, browser_path=""):
        self.profile = Path(profile).resolve()
        self.lock = threading.RLock()
        self.process = None
        self.port = None
        self.http = build_opener(ProxyHandler({}))
        self.report = {}
        self.pages = {}
        self.comment_capture = (0, [])
        self.browser_path = browser_path
        self.executable = None

    def _prepare_downloads(self):
        prefs = self.profile / "Default" / "Preferences"
        if not prefs.exists():
            downloads = self.profile.parent / "exports"
            downloads.mkdir(parents=True, exist_ok=True)
            prefs.parent.mkdir(parents=True, exist_ok=True)
            prefs.write_text(json.dumps({"download": {"default_directory": str(downloads.resolve())}}), encoding="utf-8")

    def _environment(self):
        temp, local, roaming = (self.profile / name for name in ("tmp", "appdata-local", "appdata-roaming"))
        for directory in (temp, local, roaming):
            directory.mkdir(parents=True, exist_ok=True)
        return dict(os.environ, TMP=str(temp), TEMP=str(temp), TMPDIR=str(temp),
                    LOCALAPPDATA=str(local), APPDATA=str(roaming), XDG_CACHE_HOME=str(local),
                    XDG_CONFIG_HOME=str(roaming))

    def _json(self, path, method="GET", parse=True):
        with self.http.open(Request(f"http://127.0.0.1:{self.port}{path}", method=method), timeout=2) as response:
            return json.loads(response.read(MAX_MESSAGE)) if parse else None

    def _creator_tab(self):
        for tab in self._json("/json/list"):
            url = urlsplit(tab.get("url", ""))
            if tab.get("type") == "page" and url.scheme == "https" and url.netloc == "creator.douyin.com":
                return tab
        return None

    def open(self, dashboard=None):
        with self.lock:
            if self.port:
                try:
                    self._json("/json/new?" + dashboard, "PUT") if dashboard else self._focus_creator()
                    return
                except (OSError, ValueError):
                    self.port = None
            exe = self.executable = browser_executable(self.browser_path)
            self.profile.mkdir(parents=True, exist_ok=True)
            active = self.profile / "DevToolsActivePort"
            if self.process is not None and self.process.poll() is None:
                raise CreatorError("BROWSER_UNAVAILABLE", "请关闭工作台专用浏览器窗口后重试")
            if active.is_file():
                try:
                    port, browser_id = active.read_text(encoding="ascii").splitlines()[:2]
                    self.port = int(port)
                    if urlsplit(self._json("/json/version")["webSocketDebuggerUrl"]).path == browser_id:
                        self._json("/json/new?" + dashboard, "PUT") if dashboard else self._focus_creator()
                        return
                except (OSError, ValueError, KeyError):
                    pass
                self.port = None
                active.unlink(missing_ok=True)
            args = [exe, "--remote-debugging-address=127.0.0.1", "--remote-debugging-port=0",
                    f"--user-data-dir={self.profile}", f"--disk-cache-dir={self.profile / 'cache'}",
                    f"--crash-dumps-dir={self.profile / 'crash'}", "--no-first-run", "--no-default-browser-check",
                    "--disable-breakpad", "--disable-component-update", dashboard or HOME]
            self._prepare_downloads()
            self.process = subprocess.Popen(args, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                                            stderr=subprocess.DEVNULL, env=self._environment())
            until = time.monotonic() + 8
            while time.monotonic() < until:
                try:
                    port, browser_id = active.read_text(encoding="ascii").splitlines()[:2]
                    self.port = int(port)
                    if urlsplit(self._json("/json/version")["webSocketDebuggerUrl"]).path == browser_id:
                        return
                except (OSError, ValueError, KeyError):
                    pass
                self.port = None
                if self.process.poll() is not None:
                    break
                time.sleep(0.1)
            raise CreatorError("BROWSER_UNAVAILABLE", "专用浏览器未开启本机调试端口；若已开专用窗口，请关闭它后重试")

    def _focus_creator(self):
        tab = self._creator_tab()
        if tab:
            self._json("/json/activate/" + tab["id"], parse=False)
        else:
            self._json("/json/new?" + HOME, "PUT")

    def ensure_browser(self):
        with self.lock:
            if self.port:
                try:
                    self._json("/json/version")
                    return
                except (OSError, ValueError):
                    self.port = None
            self.open()

    def _read_page(self, url, label):
        with self.lock:
            if not self.port:
                raise CreatorError("AUTH_REQUIRED", "未连接专用浏览器，请打开创作者中心并在专用窗口登录")
            if not creator_page(url):
                raise CreatorError("PAGE_UNAVAILABLE", "未识别到创作者中心的官方页面")
            target_id = None
            try:
                browser = self._json("/json/version")["webSocketDebuggerUrl"]
                target_id = cdp_call(self.port, browser, "Target.createTarget", {
                    "url": "about:blank", "background": True,
                })["targetId"]
                target = next(t["webSocketDebuggerUrl"] for t in self._json("/json/list") if t["id"] == target_id)
                responses, dom = capture_page(self.port, target, url)
            except (OSError, ValueError, KeyError, StopIteration):
                raise CreatorError("BROWSER_UNAVAILABLE", "CDP 连接失败，请检查工作台专用浏览器是否已打开") from None
            finally:
                if target_id:
                    try:
                        self._json("/json/close/" + target_id, parse=False)
                    except (OSError, ValueError):
                        pass
            totals = {}
            for row in responses:
                counts = totals.setdefault(row["kind"], {"responses": 0, "json": 0, "http": []})
                counts["responses"] += 1
                counts["json"] += isinstance(row["body"], dict)
                if row["status"] not in counts["http"]:
                    counts["http"].append(row["status"])
            final = urlsplit(dom.get("url", ""))
            login = bool(dom.get("login") or
                         (final.hostname and final.hostname.endswith(".douyin.com") and
                          ("passport" in (final.hostname + final.path) or "/login" in final.path)))
            self.report[label] = {"cdp": True, "page_loaded": bool(final.hostname), "login_wall": login,
                                  "login_ui": bool(dom.get("loggedIn")), "endpoints": totals,
                                  "visible_works": len(dom.get("work", []))}
            if login:
                raise CreatorError("AUTH_REQUIRED", "未登录，请在工作台专用浏览器窗口登录创作者中心")
            if not creator_page(dom.get("url", "")) and not responses:
                raise CreatorError("PAGE_UNAVAILABLE", f"{label}页面未加载，或未在时限内返回数据")
            for link in dom.get("links", []):
                if creator_page(link["url"]):
                    self.pages.setdefault(link["kind"], link["url"])
            return responses, dom

    def _fetch(self, path):
        with self.lock:
            if not self.port:
                raise CreatorError("AUTH_REQUIRED", "请打开创作者中心并登录")
            try:
                tab = self._creator_tab()
                if not tab:
                    raise CreatorError("AUTH_REQUIRED", "请打开创作者中心并登录")
                expression = """(async () => {
                    if (location.origin !== %s) return {login: true};
                    const res = await fetch(%s, {credentials: 'include', mode: 'same-origin',
                        signal: AbortSignal.timeout(8000)});
                    let body;
                    try { body = await res.json(); } catch {}
                    return {status: res.status, body, login: /login/i.test(new URL(res.url).pathname)};
                })()""" % (json.dumps(ORIGIN), json.dumps(ORIGIN + path))
                value = cdp_call(self.port, tab["webSocketDebuggerUrl"], "Runtime.evaluate",
                                 {"expression": expression, "awaitPromise": True,
                                  "returnByValue": True}).get("result", {}).get("value") or {}
            except (OSError, ValueError, KeyError):
                raise CreatorError("BROWSER_UNAVAILABLE", "无法读取创作者中心，请检查专用浏览器窗口") from None
        body = value.get("body")
        if value.get("login") or value.get("status") == 401:
            raise CreatorError("AUTH_REQUIRED", "请在创作者中心登录后重新同步")
        if not isinstance(body, dict) or value.get("status") != 200:
            raise CreatorError("UNSUPPORTED", "创作者中心未返回可识别的数据")
        message = str(body.get("status_msg") or body.get("message") or "")
        if body.get("status_code") in (8, 1002, 2154) or (body.get("status_code") and "登录" in message):
            raise CreatorError("AUTH_REQUIRED", "创作者中心登录已失效，请重新登录")
        if body.get("status_code") not in (0, None):
            raise CreatorError("UNSUPPORTED", "创作者中心数据暂不可用")
        return body

    def account(self):
        with self.lock:
            responses, dom = self._read_page(HOME, "账号首页")
            account = next((a for b in good_bodies(responses, "user/info")
                            if (a := self.parse_account(b)) is not None), None)
            if account is None:
                try:
                    account = self.parse_account(self._fetch(ACCOUNT))
                except CreatorError as exc:
                    if exc.code == "BROWSER_UNAVAILABLE":
                        raise
            if account is None:
                raise CreatorError("NO_ACCOUNT_DATA", "账号首页未读取到可识别的账号数据，请运行诊断")
            if account["followers"] is None and "overview" in self.pages:
                try:
                    extra, overview = self._read_page(self.pages["overview"], "数据中心")
                    for body in good_bodies(extra, "overview", "user/info"):
                        data = body.get("data", body)
                        if isinstance(data, dict) and count(data.get("follower_count")) is not None:
                            account["followers"] = count(data["follower_count"])
                            break
                    if account["followers"] is None:
                        account["followers"] = display_count(overview.get("followers"))
                except CreatorError as exc:
                    if exc.code == "AUTH_REQUIRED":
                        raise
            if account["followers"] is None:
                account["followers"] = display_count(dom.get("followers"))
            return account

    @staticmethod
    def parse_account(body):
        data = body.get("data") if isinstance(body.get("data"), dict) else body
        user = data.get("user_info") or data.get("user") or (data if "uid" in data else None)
        if isinstance(user, dict) and (uid := user.get("uid") or user.get("sec_uid") or user.get("open_id")):
            return {"id": str(uid), "nickname": user.get("nickname") or user.get("name"),
                    "signature": user.get("signature"), "followers": count(user.get("follower_count")),
                    "following": count(user.get("following_count")), "likes": count(user.get("total_favorited")),
                    "works": count(user.get("aweme_count"))}

    def works(self):
        with self.lock:
            responses, dom = self._read_page(MANAGE, "作品管理")
            captured = {}
            empty = False
            for body in good_bodies(responses, "work_list"):
                try:
                    rows = self.parse_works(body)
                except CreatorError:
                    continue
                empty = empty or not rows
                for row in rows:
                    captured.setdefault(row["id"], row)
                if len(captured) >= 20:
                    break
            if captured:
                return list(captured.values())[:20]
            visible = dom.get("work", [])
            if visible:
                for item in visible:
                    item["statistics"] = {k: display_count(v) for k, v in item["statistics"].items()}
                rows = self.parse_works({"items": visible})
                return list({r["id"]: r for r in rows}.values())
            if empty:
                return []
            raise CreatorError("NO_WORK_DATA", "作品管理页没有捕获到可识别的作品列表，请运行诊断")

    @staticmethod
    def parse_works(body):
        data = body.get("data") if isinstance(body.get("data"), dict) else {}
        items = next((v for v in (data.get("work_list"), body.get("aweme_list"), data.get("aweme_list"),
                                  body.get("items"), body.get("work_list"), data.get("items")) if isinstance(v, list)), None)
        if items is None:
            raise CreatorError("UNSUPPORTED", "作品列表结构无法识别")
        result = []
        for item in items[:20]:
            if not isinstance(item, dict):
                continue
            iid = numeric_id(item.get("aweme_id") or item.get("item_id") or item.get("id"))
            if not iid:
                continue
            stamp = count(item.get("create_time")) or count(item.get("public_time"))
            stats = item.get("statistics") if isinstance(item.get("statistics"), dict) else {}
            result.append({"id": iid, "title": str(item.get("desc") or item.get("title") or "")[:200],
                           "created": stamp // 1000 if stamp and stamp >= 10**12 else stamp,
                           "plays": count(stats.get("play_count")), "likes": count(stats.get("digg_count")),
                           "comments": count(stats.get("comment_count"))})
        if items and not result:
            raise CreatorError("UNSUPPORTED", "作品编号无法识别")
        return result

    def comments(self, item, cursor="0"):
        if not numeric_id(item) or not numeric_id(cursor):
            raise CreatorError("UNSUPPORTED", "评论参数不可用")
        try:
            with self.lock:
                body = self._captured_comments(item, cursor)
                if body is None:
                    body = self._fetch(COMMENTS + "?" + urlencode({"aweme_id": item, "cursor": cursor,
                                                                   "count": 50, "aid": 2906}))
            return self.parse_comments(body)
        except CreatorError as exc:
            if exc.code != "UNSUPPORTED":
                raise
            raise CreatorError("UNSUPPORTED", "评论读取为实验功能，当前接口不可用，请在创作者中心查看") from None
    @staticmethod
    def parse_comments(body):
        data = body.get("data") if isinstance(body.get("data"), dict) else body
        comments = data.get("comments")
        if not isinstance(comments, list) or any(
                not isinstance(c, dict) or not numeric_id(c.get("cid")) or not isinstance(c.get("text"), str)
                for c in comments[:50]):
            raise CreatorError("UNSUPPORTED", "评论列表结构无法识别")
        return {"comments": [{"cid": numeric_id(c["cid"]), "text": c["text"][:2000],
                              "digg_count": count(c.get("digg_count")), "create_time": count(c.get("create_time")),
                              "user": {k: str(c["user"].get(k) or "")[:200] for k in ("nickname", "sec_uid")}
                              if isinstance(c.get("user"), dict) else {}}
                             for c in comments[:50]], "total": count(data.get("total")),
                "cursor": str(data.get("cursor") or "0"), "has_more": data.get("has_more") in (1, True, "1")}

    def _captured_comments(self, item, cursor):
        page = self.pages.get("comments")
        captured_at, responses = self.comment_capture
        if time.monotonic() - captured_at >= 60 or not captured_at:
            if page is None:
                try:
                    tabs = self._json("/json/list")
                except (OSError, ValueError):
                    raise CreatorError("BROWSER_UNAVAILABLE", "CDP 连接失败，请检查专用浏览器窗口") from None
                page = next((url for tab in tabs if tab.get("type") == "page"
                             and creator_page(url := tab.get("url", ""))
                             and re.search(r"(?:comment|interaction)", urlsplit(url).path, re.I)), None)
            if not page:
                return None
            responses, _ = self._read_page(page, "评论管理")
            self.comment_capture = (time.monotonic(), responses)
        for row in responses:
            params = parse_qs(urlsplit(row["url"]).query)
            item_ids = params.get("aweme_id") or params.get("item_id") or params.get("video_id")
            if item_ids == [item] and params.get("cursor", ["0"]) == [cursor]:
                body = next(good_bodies([row], "comment/list"), None)
                if body is not None:
                    return body
        return None
