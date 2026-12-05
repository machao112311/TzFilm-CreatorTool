"""Read-only, local Creator Center integration. Browser credentials stay in the browser."""

import base64
import hashlib
import json
import os
import shutil
import socket
import struct
import subprocess
import sys
import threading
import time
from pathlib import Path
from urllib.parse import urlencode, urlsplit
from urllib.request import ProxyHandler, Request, build_opener

ORIGIN = "https://creator.douyin.com"
HOME = ORIGIN + "/creator-micro/home"
WORKS = "/janus/douyin/creator/pc/work_list"
ACCOUNT = "/web/api/media/user/info/?aid=1128"
COMMENTS = "/janus/douyin/creator/pc/comment/list"
MAX_MESSAGE = 8 * 1024 * 1024


class CreatorError(Exception):
    def __init__(self, code, message):
        super().__init__(message)
        self.code = code


def browser_executable():
    roots = [Path(os.environ[key]) for key in ("ProgramFiles(x86)", "ProgramFiles", "LOCALAPPDATA")
             if os.environ.get(key)]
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
    raise CreatorError("BROWSER_MISSING", "没有找到已安装的 Edge 或 Chrome")


def cdp_call(port, target, method, params):
    url = urlsplit(target)
    if (url.scheme, url.hostname, url.port) != ("ws", "127.0.0.1", port) or not url.path.startswith("/devtools/page/"):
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

        send(1, json.dumps({"id": 1, "method": method, "params": params}).encode())
        message = bytearray()
        until = time.monotonic() + 15
        while time.monotonic() < until:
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
                packet = json.loads(message)
                message.clear()
                if packet.get("id") == 1:
                    if packet.get("error"):
                        raise OSError("DevTools command failed")
                    return packet.get("result") or {}
        raise TimeoutError("DevTools response timed out")


def count(value):
    if type(value) is int and value >= 0:
        return value
    if isinstance(value, str) and value.isascii() and value.isdecimal() and len(value) <= 18:
        return int(value)
    return None


def numeric_id(value):
    value = str(value or "")
    return value if value.isascii() and value.isdecimal() and len(value) <= 30 else ""


class CreatorData:
    def __init__(self, profile):
        self.profile = Path(profile).resolve()
        self.lock = threading.RLock()
        self.process = None
        self.port = None
        self.http = build_opener(ProxyHandler({}))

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
            exe = browser_executable()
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
            raise CreatorError("BROWSER_UNAVAILABLE", "无法打开工作台专用浏览器，请关闭该窗口后重试")

    def _focus_creator(self):
        tab = self._creator_tab()
        if tab:
            self._json("/json/activate/" + tab["id"], parse=False)
        else:
            self._json("/json/new?" + HOME, "PUT")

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
        if value.get("login") or value.get("status") in (401, 403):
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
        body = self._fetch(ACCOUNT)
        user = body.get("user_info") or body.get("user")
        if not isinstance(user, dict) or not (user.get("uid") or user.get("sec_uid") or user.get("open_id")):
            raise CreatorError("AUTH_REQUIRED", "未读取到已登录账号，请在创作者中心检查登录")
        return {"id": str(user.get("uid") or user.get("sec_uid") or user.get("open_id")),
                "nickname": user.get("nickname") or user.get("name"), "signature": user.get("signature"),
                "followers": count(user.get("follower_count")), "following": count(user.get("following_count")),
                "likes": count(user.get("total_favorited")), "works": count(user.get("aweme_count"))}

    def works(self):
        body = self._fetch(WORKS + "?" + urlencode({"count": 20, "max_cursor": 0, "status": 0, "scene": 7,
                                                     "device_platform": "webapp", "aid": 2906}))
        data = body.get("data") if isinstance(body.get("data"), dict) else {}
        items = next((v for v in (data.get("work_list"), body.get("aweme_list"), data.get("aweme_list"),
                                  body.get("items")) if isinstance(v, list)), None)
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
            body = self._fetch(COMMENTS + "?" + urlencode({"aweme_id": item, "cursor": cursor,
                                                            "count": 50, "aid": 2906}))
            data = body.get("data") if isinstance(body.get("data"), dict) else body
            comments = data.get("comments")
            if not isinstance(comments, list) or any(
                    not isinstance(c, dict) or not numeric_id(c.get("cid")) or not isinstance(c.get("text"), str)
                    for c in comments):
                raise CreatorError("UNSUPPORTED", "")
        except CreatorError as exc:
            if exc.code != "UNSUPPORTED":
                raise
            raise CreatorError("UNSUPPORTED", "评论读取为实验功能，当前接口不可用，请在创作者中心查看") from None
        return {"comments": [{"cid": numeric_id(c["cid"]), "text": c["text"],
                              "digg_count": count(c.get("digg_count")), "create_time": count(c.get("create_time")),
                              "user": {k: str(c["user"].get(k) or "") for k in ("nickname", "sec_uid")}
                              if isinstance(c.get("user"), dict) else {}}
                             for c in comments[:50]], "total": count(data.get("total")),
                "cursor": str(data.get("cursor") or "0"), "has_more": data.get("has_more") in (1, True, "1")}
