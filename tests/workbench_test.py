"""Offline tests for the Creator Center adapter and workbench data flow."""

import base64
import hashlib
import http.client
import json
import os
import socket
import sys
import tempfile
import threading
import unittest
from contextlib import contextmanager
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import creator_data as cd
from creator_extension import ACTIVE_SECONDS, ExtensionFeed
import server


class AdapterTests(unittest.TestCase):
    def setUp(self):
        self.creator = cd.CreatorData("unused")
        self.creator.port = 9222

    def test_macos_standard_browser_bundles(self):
        edge = Path("/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge")
        chrome = Path("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome")
        with patch.object(cd.sys, "platform", "darwin"), patch.object(cd.shutil, "which", return_value=None):
            for present, expected in (({edge, chrome}, edge), ({chrome}, chrome)):
                with patch.object(Path, "is_file", lambda path: path in present):
                    self.assertEqual(cd.browser_executable(), str(expected))

    def test_windows_ego_and_explicit_browser_precedence(self):
        ego_rel = "Citro Labs/ego lite/Application/ego.exe"
        folders = ("C:/Program Files", "C:/Program Files (x86)", "/custom-local-appdata")
        edge = Path("C:/Program Files/Microsoft/Edge/Application/msedge.exe")
        with patch.dict(os.environ, {"ProgramFiles": "C:/Program Files", "LOCALAPPDATA": folders[2],
                                     "DY_DASH_BROWSER_PATH": ""}), patch.object(cd.sys, "platform", "win32"):
            for folder in folders:
                ego = Path(folder) / ego_rel
                with patch.object(Path, "is_file", lambda p: p in (ego, edge)):
                    self.assertEqual(cd.browser_executable(), str(ego))
            explicit, env = Path("/D/custom.exe"), Path("/D/from-env.exe")
            with patch.object(Path, "is_file", lambda p: p in (ego, explicit, env)):
                self.assertEqual(cd.browser_executable(str(explicit)), str(explicit))
                with patch.dict(os.environ, {"DY_DASH_BROWSER_PATH": str(env)}):
                    self.assertEqual(cd.browser_executable(str(explicit)), str(env))

    def read(self, method, payload, status=200):
        tab = {"webSocketDebuggerUrl": "ws://127.0.0.1:9222/devtools/page/fake"}
        reply = {"result": {"value": {"status": status, "body": payload}}}
        with patch.object(self.creator, "_json", return_value=[]), patch.object(self.creator, "_creator_tab", return_value=tab), patch.object(cd, "cdp_call", return_value=reply) as call:
            result = method()
            self.assertEqual(call.call_args.args[2], "Runtime.evaluate")
            expression = call.call_args.args[3]["expression"]
            self.assertIn("credentials: 'include'", expression)
            self.assertIn("location.origin !==", expression)
            self.assertNotIn("document.cookie", expression)
            return result, expression

    def test_account_and_works(self):
        user = {"kind": "user/info", "status": 200, "body": {"user_info": {"uid": "88", "nickname": "测试"}}}
        work = {"kind": "work_list", "status": 200, "body": {"data": {"work_list": [
            {"aweme_id": "123", "desc": "片段", "create_time": 1700000000000,
             "statistics": {"play_count": "25", "comment_count": 4}}]}}}
        with patch.object(self.creator, "_fetch", side_effect=AssertionError("Unexpected direct fetch")):
            with patch.object(self.creator, "_read_page", return_value=([user], {"followers": "1.2万"})) as page:
                self.assertEqual(self.creator.account()["followers"], 12000)
                page.assert_called_once_with(cd.HOME, "账号首页")
            with patch.object(self.creator, "_read_page", return_value=([work], {})) as page:
                self.assertEqual(self.creator.works(), [{"id": "123", "title": "片段", "created": 1700000000,
                                                        "plays": 25, "likes": None, "comments": 4}])
                page.assert_called_once_with(cd.MANAGE, "作品管理")
            work["body"]["data"]["work_list"].clear()
            with patch.object(self.creator, "_read_page", return_value=([work], {})):
                self.assertEqual(self.creator.works(), [])
            with patch.object(self.creator, "_read_page", return_value=([], {"work": [
                    {"id": "321", "desc": "页面作品", "statistics": {"play_count": "1.2万"}}]})):
                self.assertEqual(self.creator.works()[0]["plays"], 12000)
            with patch.object(self.creator, "_read_page", return_value=([], {})):
                with self.assertRaisesRegex(cd.CreatorError, "没有捕获"):
                    self.creator.works()

    def test_page_subscribes_before_navigation_and_captures_completed_xhr(self):
        issued = []
        url = cd.ORIGIN + cd.WORKS + "?signature=not-for-logs"
        payload = base64.b64encode(b'{"data":{"work_list":[{"aweme_id":"123"}]}}').decode()
        packets = iter([
            {"id": 1, "result": {}}, {"id": 2, "result": {}}, {"id": 3, "result": {}},
            {"method": "Network.responseReceived", "params": {"requestId": "r", "type": "XHR",
                                                              "response": {"url": url, "status": 200}}},
            {"method": "Network.responseReceived", "params": {"requestId": "ignore", "type": "XHR",
                         "response": {"url": "https://example.com" + cd.WORKS, "status": 200}}},
            {"method": "Network.loadingFinished", "params": {"requestId": "r"}},
            {"id": 4, "result": {"body": payload, "base64Encoded": True}},
            {"method": "Page.loadEventFired"},
            {"id": 5, "result": {"result": {"value": {"url": cd.MANAGE, "loggedIn": True}}}},
        ])

        @contextmanager
        def connection(*_):
            def send(method, params):
                issued.append((method, params))
                return len(issued)

            def receive(_):
                try:
                    return next(packets)
                except StopIteration:
                    raise TimeoutError from None

            yield send, receive

        with patch.object(cd, "cdp_connection", connection):
            responses, dom = cd.capture_page(9222, "unused", cd.MANAGE)
        self.assertEqual([method for method, _ in issued],
                         ["Network.enable", "Page.enable", "Page.navigate", "Network.getResponseBody", "Runtime.evaluate"])
        self.assertEqual(responses[0]["body"]["data"]["work_list"][0]["aweme_id"], "123")
        self.assertEqual(len(responses), 1)
        self.assertTrue(dom["loggedIn"])

    def test_comments_and_failure_states(self):
        fetch = lambda: self.creator.comments("123", "0")
        result, expr = self.read(fetch, {"data": {"comments": [{"cid": "321", "text": "你好"}], "total": 1}})
        self.assertIn("aweme_id=123", expr)
        self.assertEqual(result["comments"][0]["text"], "你好")
        with self.assertRaises(cd.CreatorError) as auth:
            self.read(fetch, {}, status=401)
        self.assertEqual(auth.exception.code, "AUTH_REQUIRED")
        with self.assertRaisesRegex(cd.CreatorError, "实验功能"):
            self.read(fetch, {}, status=403)
        with self.assertRaisesRegex(cd.CreatorError, "实验功能") as unsupported:
            self.read(fetch, {"data": {"unknown": []}})
        self.assertEqual(unsupported.exception.code, "UNSUPPORTED")

    def test_page_comments_require_exact_work_and_cursor(self):
        page = cd.ORIGIN + "/creator-micro/interaction/comments"
        self.creator.pages["comments"] = page
        comment = {"kind": "comment/list", "status": 200,
                   "url": cd.ORIGIN + cd.COMMENTS + "?aweme_id=123&cursor=3",
                   "body": {"comments": [{"cid": "321", "text": "测试评论"}]}}
        with patch.object(self.creator, "_read_page", return_value=([comment], {})) as read:
            with patch.object(self.creator, "_fetch", side_effect=cd.CreatorError("UNSUPPORTED", "")) as fallback:
                self.assertEqual(self.creator.comments("123", "3")["comments"][0]["cid"], "321")
                fallback.assert_not_called()
                for item, cursor in (("321", "3"), ("123", "0")):
                    with self.assertRaises(cd.CreatorError):
                        self.creator.comments(item, cursor)
            read.assert_called_once_with(page, "评论管理")

    def test_login_wall_uses_page_evidence_and_closes_probe_tab(self):
        tab = {"id": "new", "webSocketDebuggerUrl": "ws://127.0.0.1:9222/devtools/page/new"}
        row = {"kind": "user/info", "url": cd.ORIGIN + cd.ACCOUNT, "status": 403, "body": None}
        with patch.object(self.creator, "_json", side_effect=[{"webSocketDebuggerUrl": "browser"}, [tab], None]) as http:
            with patch.object(cd, "cdp_call", return_value={"targetId": "new"}) as create:
                with patch.object(cd, "capture_page", return_value=([row], {"url": cd.HOME, "login": True})):
                    with self.assertRaisesRegex(cd.CreatorError, "未登录"):
                        self.creator.account()
        self.assertTrue(create.call_args.args[3]["background"])
        http.assert_called_with("/json/close/new", parse=False)
        self.assertEqual(self.creator.report["账号首页"]["endpoints"]["user/info"]["http"], [403])

    def test_websocket_mask_and_fragment(self):
        captured = []
        with socket.socket() as listener:
            listener.bind(("127.0.0.1", 0))
            listener.listen()
            port = listener.getsockname()[1]

            def handle():
                conn, _ = listener.accept()
                with conn, conn.makefile("rb") as stream:
                    headers = {}
                    stream.readline()
                    for line in iter(stream.readline, b"\r\n"):
                        name, value = line.split(b":", 1)
                        headers[name.lower()] = value.strip()
                    key = headers[b"sec-websocket-key"] + b"258EAFA5-E914-47DA-95CA-C5AB0DC85B11"
                    accept = base64.b64encode(hashlib.sha1(key).digest())
                    conn.sendall(b"HTTP/1.1 101 Switching Protocols\r\nSec-WebSocket-Accept: " + accept + b"\r\n\r\n")
                    _, size = stream.read(2)
                    if size & 128:
                        mask = stream.read(4)
                        captured.append(json.loads(bytes(x ^ mask[i % 4] for i, x in enumerate(stream.read(size & 127)))))
                    conn.sendall(b'\x01\x08{"id":1,' + b'\x80\x13"result":{"ok":1}} ')

            thread = threading.Thread(target=handle, daemon=True)
            thread.start()
            result = cd.cdp_call(port, f"ws://127.0.0.1:{port}/devtools/page/fake", "Runtime.evaluate", {})
            thread.join(2)
            self.assertEqual(result, {"ok": 1})
            self.assertEqual(captured[0]["method"], "Runtime.evaluate")


class PortablePathTests(unittest.TestCase):
    def test_runtime_and_browser_ignore_inherited_temp(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            app = root / "app"
            outside = root / "outside"
            outside.mkdir()
            keys = ("TEMP", "TMP", "TMPDIR", "SQLITE_TMPDIR", "PYTHONPYCACHEPREFIX", "APPDATA", "LOCALAPPDATA")
            with patch.dict(os.environ, dict.fromkeys(keys, str(outside))), patch.object(server, "BASE", str(app)), patch.object(tempfile, "tempdir", str(outside)):
                server.configure_runtime()
                server_temp = app / "runtime" / "tmp"
                self.assertEqual(Path(tempfile.gettempdir()), server_temp)
                for key in keys[:4]:
                    self.assertEqual(Path(os.environ[key]), server_temp)
                self.assertEqual(Path(os.environ["PYTHONPYCACHEPREFIX"]), app / "runtime" / "pycache")
                self.assertEqual(os.environ["PYTHONDONTWRITEBYTECODE"], "1")
                for demo, expected in ((False, app / "data" / "browser-profile"),
                                       (True, app / "runtime" / "demo-browser-profile")):
                    provider = cd.CreatorData(server.browser_profile(demo))
                    self.assertEqual(provider.profile, expected)

                    def start(args, **kwargs):
                        self.assertEqual(args[0], "ego.exe")
                        self.assertIn("--remote-debugging-address=127.0.0.1", args)
                        self.assertIn("--remote-debugging-port=0", args)
                        for flag, path in (("user-data-dir", expected), ("disk-cache-dir", expected / "cache"),
                                           ("crash-dumps-dir", expected / "crash")):
                            self.assertIn(f"--{flag}={path}", args)
                        for key in ("TEMP", "TMP", "TMPDIR", "LOCALAPPDATA", "APPDATA", "XDG_CACHE_HOME", "XDG_CONFIG_HOME"):
                            self.assertTrue(expected in Path(kwargs["env"][key]).parents)
                        (expected / "DevToolsActivePort").write_text("9222\n/devtools/browser/fake\n", encoding="ascii")
                        return object()

                    with patch.object(cd, "browser_executable", return_value="ego.exe"), patch.object(cd.subprocess, "Popen", side_effect=start), patch.object(provider, "_json", return_value={"webSocketDebuggerUrl": "ws://127.0.0.1:9222/devtools/browser/fake"}):
                        provider.open("http://127.0.0.1:8790/")
                    self.assertEqual(provider.port, 9222)
                self.assertEqual(list(outside.iterdir()), [])
        self.assertEqual(Path(server.DB_PATH), Path(server.BASE) / "data" / "dashboard.db")


class DatabaseTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        for key, value in {"DATA_DIR": tmp.name, "DB_PATH": str(Path(tmp.name) / "test.db"),
                           "CREATOR_ERROR": cd.CreatorError, "CONN": None, "CREATOR_MODE": "unavailable",
                           "STATE": {}, "POLL": {k: dict(v) for k, v in server.POLL.items()}}.items():
            replacement = patch.object(server, key, value)
            replacement.start()
            self.addCleanup(replacement.stop)
        server.db_init()
        self.addCleanup(server.CONN.close)

    def test_loopback_extension_ingest_and_diagnostics(self):
        feed = ExtensionFeed()
        with patch.object(server, "CREATOR_EXTENSION", feed), patch.object(server, "CREATOR", cd.CreatorData("unused")), \
                patch.object(server, "BASE", server.DATA_DIR), server.DashServer(("127.0.0.1", 0), server.Handler) as srv:
            thread = threading.Thread(target=srv.serve_forever, daemon=True)
            thread.start()

            def post(kind, data, *, origin="chrome-extension://" + "a" * 32, key="0", size=None, **extra):
                packet = {"kind": kind, "data": data, "session": key * 36,
                          "page": "/creator-micro/content/manage", **extra}
                headers = {"Content-Type": "application/json"}
                if origin is not None:
                    headers["Origin"] = origin
                if size is not None:
                    headers["Content-Length"] = str(size)
                conn = http.client.HTTPConnection(*srv.server_address, timeout=2)
                try:
                    conn.request("POST", "/api/creator/ingest", json.dumps(packet), headers)
                    res = conn.getresponse()
                    res.read()
                    return res.status
                finally:
                    conn.close()

            try:
                self.assertEqual(post("heartbeat", {}, origin="https://creator.douyin.com"), 403)
                self.assertEqual(post("heartbeat", {}, origin="http://localhost:8790"), 403)
                self.assertEqual(post("heartbeat", {}, size=524289), 413)
                self.assertEqual(post("other", {}), 400)
                self.assertEqual(post("heartbeat", {"logged_in": True, "followers": "1.2万"}, origin=None), 200)
                self.assertTrue(feed.status()["connected"])
                self.assertEqual(post("work_list", {"data": {"work_list": [{"aweme_id": "123", "title": "作品",
                    "statistics": {"play_count": 90}}]}}), 200)
                self.assertEqual(post("comment/list", {"comments": [{"cid": "987", "text": "评论",
                    "user": {"nickname": "观众"}}], "total": 1}, item="123"), 200)
                self.assertIsNone(server.kv_get("creator_account_id"))
                self.assertEqual(post("user/info", {"data": {"user_info": {"uid": "1", "nickname": "手作"}}}), 200)
                state = server.api_state({})
                self.assertEqual(state["followers"]["current"], 12000)
                self.assertEqual(state["works"][0]["plays"], 90)
                self.assertEqual(server.api_comments({"item": "123"})["comments"][0]["text"], "评论")
                self.assertEqual(post("user/info", {"user_info": {"uid": "2", "follower_count": 3}}, key="1"), 409)
                self.assertEqual(server.kv_get("creator_account_id"), "1")
                with patch.object(server.CREATOR, "ensure_browser", side_effect=AssertionError("unexpected browser")):
                    result = server.api_creator_sync({})
                self.assertTrue(result["extension"]["logged_in"])
                self.assertEqual(result["extension"]["endpoints"], {"work_list": 1, "user/info": 1, "comment/list": 1})
                self.assertEqual(post("heartbeat", {"logged_in": False}), 200)
                self.assertFalse(feed.status()["account_ready"])
                with patch("creator_extension.time.time", return_value=feed.last_heartbeat + ACTIVE_SECONDS + 1):
                    self.assertFalse(feed.status()["connected"])
                with patch.object(server, "DEMO", True):
                    self.assertEqual(post("heartbeat", {}), 409)
            finally:
                srv.shutdown()
                thread.join()

    def test_live_provider_to_dashboard(self):
        class Fake:
            def account(self):
                return {"id": "1", "nickname": "手作", "followers": 25}

            def works(self):
                return [{"id": "123", "title": "第一条", "created": 1700000000, "plays": 90, "likes": 2, "comments": 5}]

            def comments(self, item, cursor):
                return {"comments": [{"cid": "987", "text": "观众评论", "user": {"nickname": "观众"}}],
                        "total": 1, "cursor": cursor, "has_more": False}

        server.x("INSERT INTO followers VALUES(?, ?)", (1, 1000))
        with patch.object(server, "CREATOR", Fake()), patch.object(server, "run_cli", side_effect=AssertionError("Unexpected CLI")):
            self.assertEqual(server.task_auth(), (True, ""))
            self.assertEqual(server.task_works(), (True, ""))
            self.assertEqual(server.task_comments(), (True, ""))
            state = server.api_state({})
            self.assertEqual(state["creator"]["mode"], "live")
            self.assertEqual(state["followers"]["current"], 25)
            server.x("INSERT INTO creator_followers VALUES(?, ?, ?)", ("other-account", state["now"], 2000))
            self.assertEqual([n for _, n in server.follower_rows()], [25])
            self.assertEqual([n for _, n in server.api_state({})["followers"]["series"]], [25])
            self.assertEqual(state["works"][0]["label"], "第一条")
            self.assertEqual(state["works"][0]["plays"], 90)
            self.assertEqual(state["works"][0]["creator_comments"], 5)
            self.assertEqual(server.api_comments({"item": "123"})["comments"][0]["text"], "观众评论")
            with patch.object(Fake, "works", return_value=[]):
                self.assertEqual(server.task_works(), (True, ""))
            self.assertEqual(server.api_state({})["works"], [])
            self.assertFalse(server.GATE.run(["comment", "list", "--video-id", "123"])["ok"])
            self.assertIsNotNone(server.q1("SELECT item_id FROM works WHERE item_id='123'"))
            self.assertEqual(server.api_reply({"confirmed": True})[0], 403)
            self.assertFalse(server.GATE.run(["search", "video"])["ok"])
        with patch.object(server, "CREATOR", Fake()), patch.object(server, "run_cli", return_value={"ok": True}) as cli:
            self.assertTrue(server.GATE.run(["video", "text"])["ok"])
            cli.assert_called_once()
        with patch.object(server, "CREATOR", Fake()), patch.object(Fake, "account", side_effect=cd.CreatorError("AUTH_REQUIRED", "请登录")):
            self.assertFalse(server.task_auth()[0])
            self.assertEqual(server.api_state({})["creator"]["mode"], "unavailable")
            self.assertTrue(server.api_state({})["auth_needed"])

    def test_workflow_storage_and_export(self):
        server.api_workflow_profile({"positioning": "独立创作", "audience": "新手", "tone": "简洁"})
        server.x("INSERT INTO ideas(vid, title, note) VALUES(?,?,?)", ("123", "收藏选题", "要点"))
        draft_id = server.api_workflow_draft({"topic": "收藏选题", "markdown": "正文",
                                              "planned_on": "2027-01-02", "checklist": 1})["id"]
        data = server.api_workflow({})
        self.assertEqual(data["profile"]["tone"], "简洁")
        self.assertEqual(data["ideas"][0]["title"], "收藏选题")
        self.assertEqual(data["drafts"][0]["planned_on"], "2027-01-02")
        exported = server.api_workflow_export({"id": str(draft_id)})["markdown"]
        self.assertIn("正文", exported)
        self.assertIn("- [x] 已核对事实和素材版权", exported)
        self.assertEqual(server.api_workflow_draft({"id": draft_id, "topic": "改", "planned_on": "2027-02-30"})[0], 400)
        server.api_workflow_draft({"id": draft_id, "remove": True})
        self.assertEqual(server.api_workflow_export({"id": str(draft_id)})[0], 404)
        self.assertGreater(server.api_workflow_draft({"topic": "另一条"})["id"], draft_id)

    def test_workflow_id_migration_preserves_existing_drafts(self):
        server.x("DROP TABLE workflow_drafts")
        server.x(server.WORKFLOW_DRAFTS_SCHEMA.replace(" AUTOINCREMENT", ""))
        server.x("INSERT INTO workflow_drafts VALUES(?, ?, ?, ?, ?, ?)", (7, "原草稿", "正文", "2030-01-01", 3, 1))
        server.CONN.close()
        server.db_init()
        self.addCleanup(server.CONN.close)
        self.assertEqual(server.api_workflow({})["drafts"][0]["topic"], "原草稿")
        server.api_workflow_draft({"id": 7, "remove": True})
        self.assertGreater(server.api_workflow_draft({"topic": "新草稿"})["id"], 7)

    def test_diagnostics_starts_browser_and_logs_only_summary(self):
        creator = cd.CreatorData(Path(server.DATA_DIR) / "profile")
        creator.executable = "C:/Program Files/Citro Labs/ego lite/Application/ego.exe"

        def account():
            creator.report["账号首页"] = {"login_ui": False, "login_wall": True, "endpoints": {}}
            raise cd.CreatorError("AUTH_REQUIRED", "未登录，请在专用窗口登录")

        with patch.object(server, "CREATOR", creator), patch.object(server, "BASE", server.DATA_DIR):
            with patch.object(creator, "open") as start, patch.object(creator, "account", side_effect=account):
                result = server.api_creator_sync({})
            start.assert_called_once_with()
            self.assertTrue(result["steps"][0]["ok"])
            self.assertFalse(result["steps"][1]["ok"])
            self.assertEqual(result["browser_path"], creator.executable)
            contents = Path(server.BASE) / "runtime" / "logs" / "creator-diagnostics.json"
            self.assertNotIn("browser_path", json.loads(contents.read_text(encoding="utf-8")))
            path = Path(server.BASE) / "custom.exe"
            path.touch()
            self.assertEqual(server.api_settings_save({"browser_path": str(path)})["settings"]["browser_path"], str(path))
            self.assertEqual(server.settings_get()["browser_path"], str(path))


if __name__ == "__main__":
    unittest.main()
