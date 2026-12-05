"""Offline tests for the Creator Center adapter and workbench data flow."""

import base64
import hashlib
import json
import os
import socket
import sys
import tempfile
import threading
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import creator_data as cd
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

    def read(self, method, payload, status=200):
        tab = {"webSocketDebuggerUrl": "ws://127.0.0.1:9222/devtools/page/fake"}
        reply = {"result": {"value": {"status": status, "body": payload}}}
        with patch.object(self.creator, "_creator_tab", return_value=tab), patch.object(cd, "cdp_call", return_value=reply) as call:
            result = method()
            self.assertEqual(call.call_args.args[2], "Runtime.evaluate")
            expression = call.call_args.args[3]["expression"]
            self.assertIn("credentials: 'include'", expression)
            self.assertIn("location.origin !==", expression)
            self.assertNotIn("document.cookie", expression)
            return result, expression

    def test_account_and_works(self):
        account, expr = self.read(self.creator.account, {"user_info": {"uid": "88", "nickname": "测试",
                                                                      "follower_count": "120"}})
        self.assertIn(cd.ACCOUNT, expr)
        self.assertEqual(account["followers"], 120)
        rows, expr = self.read(self.creator.works, {"data": {"work_list": [
            {"aweme_id": "123", "desc": "片段", "create_time": 1700000000000,
             "statistics": {"play_count": "25", "comment_count": 4}}]}})
        self.assertIn(cd.WORKS, expr)
        self.assertEqual(rows, [{"id": "123", "title": "片段", "created": 1700000000,
                                 "plays": 25, "likes": None, "comments": 4}])
        self.assertEqual(self.read(self.creator.works, {"data": {"work_list": []}})[0], [])

    def test_comments_and_failure_states(self):
        fetch = lambda: self.creator.comments("123", "0")
        result, expr = self.read(fetch, {"data": {"comments": [{"cid": "321", "text": "你好"}], "total": 1}})
        self.assertIn("aweme_id=123", expr)
        self.assertEqual(result["comments"][0]["text"], "你好")
        with self.assertRaises(cd.CreatorError) as auth:
            self.read(fetch, {}, status=403)
        self.assertEqual(auth.exception.code, "AUTH_REQUIRED")
        with self.assertRaisesRegex(cd.CreatorError, "实验功能") as unsupported:
            self.read(fetch, {"data": {"unknown": []}})
        self.assertEqual(unsupported.exception.code, "UNSUPPORTED")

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
                        for flag, path in (("user-data-dir", expected), ("disk-cache-dir", expected / "cache"),
                                           ("crash-dumps-dir", expected / "crash")):
                            self.assertIn(f"--{flag}={path}", args)
                        for key in ("TEMP", "TMP", "TMPDIR", "LOCALAPPDATA", "APPDATA", "XDG_CACHE_HOME", "XDG_CONFIG_HOME"):
                            self.assertTrue(expected in Path(kwargs["env"][key]).parents)
                        (expected / "DevToolsActivePort").write_text("9222\n/devtools/browser/fake\n", encoding="ascii")
                        return object()

                    with patch.object(cd, "browser_executable", return_value="browser.exe"), patch.object(cd.subprocess, "Popen", side_effect=start), patch.object(provider, "_json", return_value={"webSocketDebuggerUrl": "ws://127.0.0.1:9222/devtools/browser/fake"}):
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


if __name__ == "__main__":
    unittest.main()
