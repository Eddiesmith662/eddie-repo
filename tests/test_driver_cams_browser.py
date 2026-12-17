"""Driver cams on the real overlay page, in a browser (Playwright; skipped where it isn't installed).

VDO.Ninja itself isn't used here: its address is answered by a small stand-in page that does the two things the overlay
relies on (tried against the real site with a made-up room on Dec 16, 2026): it answers "who is in the room" with
{address: the name the guest typed}, and a single guest's page says when its picture has arrived. So these tests need
no internet and show nobody's camera. Made-up drivers only."""
import threading
import time
import unittest

import support  # noqa: F401  (first: throwaway data folder)
import cams
import replay
import server

STANDIN = """<!doctype html><body style="margin:0;background:#063"><script>
const q = new URLSearchParams(location.search);
addEventListener('message', e => { if (e.data && e.data.getStreamIDs) parent.postMessage({ streamIDs: %s, cib: e.data.cib }, '*'); });
if (q.has('view')) setTimeout(() => parent.postMessage({ action: 'video-element-created', streamID: q.get('view') }, '*'), 150);
</script>"""


@unittest.skipUnless(__import__("importlib").util.find_spec("playwright"), "Playwright isn't installed here")
class DriverCams(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        import json
        live = None
        for r, lv in replay.replay("talladega-2026-10-24-caution"):
            live = lv
            if lv.get("flag") == "green" and (lv.get("lap") or 0) >= 20:
                break
        order = [c for c in sorted(live["cars"], key=lambda c: c.get("pos") or 999) if c.get("pos")]
        cls.a, cls.b, cls.nocam = order[2], order[6], order[0]
        cls.a["name"], cls.b["name"], cls.nocam["name"] = "Test Alpha", "Test Bravo", "Test Nocam"
        cls.live = dict(live, camCarIdx=cls.a["idx"])
        cls.was = server.STATE.live, dict(server.STATE.settings.get("show") or {})
        server.STATE.set_live(cls.live)
        cams.command(server.STATE, {"cmd": "room", "room": "Test_Room1"})
        cls.httpd = server.QuietServer(("127.0.0.1", 0), server.Handler)   # port 0: a free one, never 8765/8766
        cls.port = cls.httpd.server_address[1]
        threading.Thread(target=cls.httpd.serve_forever, daemon=True).start()
        from playwright.sync_api import sync_playwright
        cls.pw = sync_playwright().start()
        cls.browser = cls.pw.chromium.launch()
        cls.page = cls.browser.new_page(viewport={"width": 1920, "height": 1080})
        room = json.dumps({"aaa111": "Test Alpha", "bbb222": "#%s" % cls.b["num"], "ccc333": "Race Director"})
        cls.asked = []
        def standin(route):
            cls.asked.append(route.request.url)
            route.fulfill(content_type="text/html", body=STANDIN % room)
        cls.page.route("https://vdo.ninja/**", standin)
        cls.page.goto("http://127.0.0.1:%d/overlay?preview" % cls.port)    # ?preview: not the broadcast copy
        end = time.time() + 15
        while time.time() < end and len(cams.roster()) < 3:
            time.sleep(0.2)

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.pw.stop()
        cls.httpd.shutdown()
        cls.httpd.server_close()
        cams.command(server.STATE, {"cmd": "room", "room": ""})
        cams.set_roster([])
        server.STATE.update_settings({"camPip": dict(cams.PIP_DEFAULTS)})
        server.STATE.set_live(cls.was[0])
        server.STATE.settings["show"] = cls.was[1]

    def setUp(self):
        server.STATE.update_settings({"show": {"cams": False, "campip": False}, "camPip": {"num": "", "follow": False}})
        server.STATE.set_live(self.live)
        self.off("camroom")
        self.off("campip")

    def off(self, el, timeout=8000):
        self.page.wait_for_function("id => document.getElementById(id).classList.contains('off')", arg=el, timeout=timeout)

    def on(self, el, timeout=8000):
        self.page.wait_for_function("id => !document.getElementById(id).classList.contains('off')", arg=el, timeout=timeout)

    def src(self, el):
        return self.page.evaluate("id => document.getElementById(id).getAttribute('src') || ''", el)

    def test_the_page_reads_the_room_and_each_camera_finds_its_car(self):
        got = {g["label"]: (g["num"], g["how"]) for g in cams.live_block(server.STATE.live, server.STATE.settings["cams"])["list"]}
        self.assertEqual(got["Test Alpha"], (str(self.a["num"]), "name"))
        self.assertEqual(got["#%s" % self.b["num"]], (str(self.b["num"]), "number"))
        self.assertEqual(got["Race Director"], ("", ""))
        self.assertIn("novideo", self.src("camdata"))           # names only: no pictures are received for this

    def test_nothing_is_on_until_a_button_is_pressed(self):
        time.sleep(1.5)
        self.assertTrue(self.page.evaluate("document.getElementById('camroom').classList.contains('off') && document.getElementById('campip').classList.contains('off')"))

    def test_a_hidden_small_box_lets_go_of_the_picture(self):
        # kept for 15 s in case the same driver is wanted again, then nothing is received while it's off
        server.STATE.update_settings({"show": {"campip": True}, "camPip": {"num": str(self.a["num"])}})
        self.on("campip")
        server.STATE.update_settings({"show": {"campip": False}})
        self.off("campip")
        self.assertIn("view=aaa111", self.src("camPipF"))
        self.page.wait_for_function("document.getElementById('camPipF').getAttribute('src') === 'about:blank'", timeout=22000)

    def test_the_whole_room_comes_on_and_lets_go_when_hidden(self):
        server.STATE.update_settings({"show": {"cams": True}})
        self.on("camroom")
        self.assertIn("scene&room=Test_Room1", self.src("camRoomF"))
        self.assertIn("&cover", self.src("camRoomF"))           # pictures fill their tiles, no black bars (Dec 17, 2026)
        server.STATE.update_settings({"show": {"cams": False}})
        self.off("camroom")
        self.page.wait_for_function("document.getElementById('camRoomF').getAttribute('src') === 'about:blank'", timeout=6000)

    def test_one_driver_in_the_small_box(self):
        server.STATE.update_settings({"show": {"campip": True}, "camPip": {"num": str(self.a["num"])}})
        self.on("campip")
        self.assertIn("view=aaa111&solo&room=Test_Room1", self.src("camPipF"))
        self.assertIn("&cover", self.src("camPipF"))
        self.assertEqual(self.page.evaluate("[cpPos.textContent, cpNum.textContent, cpName.textContent]"),
                         ["P%s" % self.a["pos"], str(self.a["num"]), "T. ALPHA"])     # P3, like the Driver info bar

    def test_the_small_box_follows_the_camera_and_folds_away_for_a_driver_with_no_camera(self):
        server.STATE.update_settings({"show": {"campip": True}, "camPip": {"follow": True}})
        self.on("campip")
        self.assertIn("view=aaa111", self.src("camPipF"))
        server.STATE.set_live(dict(self.live, camCarIdx=self.b["idx"]))
        self.page.wait_for_function("n => !document.getElementById('campip').classList.contains('off') && cpNum.textContent === n",
                                    arg=str(self.b["num"]), timeout=10000)
        self.assertIn("view=bbb222", self.src("camPipF"))
        server.STATE.set_live(dict(self.live, camCarIdx=self.nocam["idx"]))
        self.off("campip")

    def test_the_small_box_stays_off_for_a_picked_driver_with_no_camera(self):
        server.STATE.update_settings({"show": {"campip": True}, "camPip": {"num": str(self.nocam["num"])}})
        time.sleep(2.5)
        self.assertTrue(self.page.evaluate("document.getElementById('campip').classList.contains('off')"))

    def test_never_any_sound(self):
        server.STATE.update_settings({"show": {"cams": True, "campip": True}, "camPip": {"num": str(self.a["num"])}})
        self.on("camroom")
        self.on("campip")
        asked = [u for u in self.asked if u.startswith("https://vdo.ninja/?")]
        self.assertTrue(asked)
        self.assertEqual([u for u in asked if "&noaudio" not in u], [])

    def test_the_podium_takes_both_off(self):
        server.STATE.update_settings({"show": {"cams": True, "campip": True}, "camPip": {"num": str(self.a["num"])}})
        self.on("camroom")
        self.on("campip")
        try:
            server.STATE.update_settings({"podium": {"show": 1, "t": int(time.time() * 1000)}})
            self.off("camroom")
            self.off("campip")
        finally:
            server.STATE.update_settings({"podium": {"show": 0, "t": int(time.time() * 1000)}})


@unittest.skipUnless(__import__("importlib").util.find_spec("playwright"), "Playwright isn't installed here")
class CameraOnItsOwn(unittest.TestCase):
    """Dec 17, 2026: /drivercam is the small box's driver with nothing around it, for its own input in vMix: Eddie
    wanted the automatic switching, with the camera as a source he places and cuts to himself."""
    @classmethod
    def setUpClass(cls):
        live = None
        for r, lv in replay.replay("talladega-2026-10-24-caution"):
            live = lv
            if (lv.get("lap") or 0) >= 20:
                break
        order = [c for c in sorted(live["cars"], key=lambda c: c.get("pos") or 999) if c.get("pos")]
        cls.a, cls.b, cls.nocam = order[2], order[6], order[0]
        cls.live = dict(live, camCarIdx=cls.a["idx"])
        cls.was = server.STATE.live, dict(server.STATE.settings.get("show") or {})
        server.STATE.set_live(cls.live)
        cams.command(server.STATE, {"cmd": "room", "room": "Test_Room1"})
        cams.set_roster([{"id": "aaa111", "label": str(cls.a["num"])}, {"id": "bbb222", "label": str(cls.b["num"])}])
        cls.httpd = server.QuietServer(("127.0.0.1", 0), server.Handler)   # port 0: a free one, never 8765/8766
        threading.Thread(target=cls.httpd.serve_forever, daemon=True).start()
        from playwright.sync_api import sync_playwright
        cls.pw = sync_playwright().start()
        cls.browser = cls.pw.chromium.launch()
        cls.page = cls.browser.new_page(viewport={"width": 640, "height": 360})
        cls.asked = []
        def standin(route):
            cls.asked.append(route.request.url)
            route.fulfill(content_type="text/html", body=STANDIN % "{}")
        cls.page.route("https://vdo.ninja/**", standin)
        server.STATE.update_settings({"show": {"cams": False, "campip": False}, "camPip": {"num": "", "follow": False}})
        cls.page.goto("http://127.0.0.1:%d/drivercam" % cls.httpd.server_address[1])

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.pw.stop()
        cls.httpd.shutdown()
        cls.httpd.server_close()
        cams.command(server.STATE, {"cmd": "room", "room": ""})
        cams.set_roster([])
        server.STATE.update_settings({"camPip": dict(cams.PIP_DEFAULTS)})
        server.STATE.set_live(cls.was[0])
        server.STATE.settings["show"] = cls.was[1]

    def setUp(self):
        cams.set_roster([{"id": "aaa111", "label": str(self.a["num"])}, {"id": "bbb222", "label": str(self.b["num"])}])   # still in the room
        server.STATE.update_settings({"camPip": {"num": "", "follow": False}})
        server.STATE.set_live(self.live)
        self.showing(None)

    def showing(self, cam, timeout=10000):
        """Wait until the page shows that camera (None: nothing), with nothing else still loaded."""
        self.page.wait_for_function("""cam => { const on = [...document.querySelectorAll('iframe.on')], all = [...document.querySelectorAll('iframe')];
            const held = all.filter(f => (f.getAttribute('src') || 'about:blank') !== 'about:blank');
            return cam ? on.length === 1 && on[0].getAttribute('src').includes('view=' + cam + '&') && held.length === 1 : on.length === 0 && held.length === 0; }""",
                                    arg=cam, timeout=timeout)

    def test_nobody_picked_shows_nothing(self):
        time.sleep(1.2)
        self.showing(None)

    def test_the_picked_driver_is_loaded_without_the_small_box_being_on(self):
        server.STATE.update_settings({"camPip": {"num": str(self.a["num"])}})
        self.showing("aaa111")
        self.assertFalse(server.STATE.settings["show"]["campip"])
        src = self.page.evaluate("document.querySelector('iframe.on').getAttribute('src')")
        self.assertIn("&solo&room=Test_Room1", src)
        self.assertIn("&noaudio", src)                          # never any sound
        self.assertIn("&cover", src)

    def test_it_follows_the_camera_and_goes_see_through_for_a_driver_with_no_camera(self):
        server.STATE.update_settings({"camPip": {"follow": True}})
        self.showing("aaa111")
        server.STATE.set_live(dict(self.live, camCarIdx=self.b["idx"]))
        self.showing("bbb222")
        server.STATE.set_live(dict(self.live, camCarIdx=self.nocam["idx"]))
        self.showing(None)

    def test_the_old_picture_stays_until_the_new_one_has_arrived(self):
        server.STATE.update_settings({"camPip": {"follow": True}})
        self.showing("aaa111")
        # watch every change of what is showing while the camera moves to the other driver
        self.page.evaluate("""() => { window.seen = []; window.watch = setInterval(() => {
            const on = document.querySelector('iframe.on'); seen.push(on ? on.getAttribute('src').match(/view=(\\w+)/)[1] : ''); }, 20); }""")
        server.STATE.set_live(dict(self.live, camCarIdx=self.b["idx"]))
        self.showing("bbb222")
        time.sleep(0.2)                                          # let the watcher see the new one too
        seen = self.page.evaluate("() => { clearInterval(window.watch); return window.seen; }")
        self.assertNotIn("", seen)                               # never empty in between
        self.assertEqual(sorted(set(seen)), ["aaa111", "bbb222"])

    def test_every_address_asked_for_is_muted(self):
        server.STATE.update_settings({"camPip": {"num": str(self.b["num"])}})
        self.showing("bbb222")
        asked = [u for u in self.asked if u.startswith("https://vdo.ninja/?")]
        self.assertTrue(asked)
        self.assertEqual([u for u in asked if "&noaudio" not in u], [])


@unittest.skipUnless(__import__("importlib").util.find_spec("playwright"), "Playwright isn't installed here")
class ByNetworkAddress(unittest.TestCase):
    """Dec 17, 2026: Eddie's vMix is on the production PC and loads the overlay from the iRacing PC by its network
    address. A browser doesn't treat that page as safe, and VDO.Ninja then only works for a room used with
    &password=false (tried against the real site). So: with that, the overlay loads the room there; without it, it
    loads nothing and tells the control panel why. "overlay-pc" stands in for the network address."""
    @classmethod
    def setUpClass(cls):
        cls.httpd = server.QuietServer(("127.0.0.1", 0), server.Handler)   # port 0: a free one, never 8765/8766
        threading.Thread(target=cls.httpd.serve_forever, daemon=True).start()
        from playwright.sync_api import sync_playwright
        cls.pw = sync_playwright().start()
        cls.browser = cls.pw.chromium.launch(args=["--host-resolver-rules=MAP overlay-pc 127.0.0.1"])

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.pw.stop()
        cls.httpd.shutdown()
        cls.httpd.server_close()
        cams.command(server.STATE, {"cmd": "room", "room": ""})
        cams.set_roster([])

    def open(self):
        page = self.browser.new_page(viewport={"width": 1920, "height": 1080})
        asked = []
        def standin(route):
            asked.append(route.request.url)
            route.fulfill(content_type="text/html", body=STANDIN % '{"aaa111": "Test Alpha"}')
        page.route("https://vdo.ninja/**", standin)
        page.goto("http://overlay-pc:%d/overlay?preview" % self.httpd.server_address[1])
        self.assertFalse(page.evaluate("isSecureContext"))
        return page, asked

    def test_a_room_with_encryption_off_is_read(self):
        cams.set_roster([], now=0)
        cams.command(server.STATE, {"cmd": "room", "room": "https://vdo.ninja/?room=Test_Room1&password=false"})
        page, asked = self.open()
        end = time.time() + 15
        while time.time() < end and not cams.roster():
            time.sleep(0.2)
        page.close()
        self.assertEqual([g["label"] for g in cams.roster()], ["Test Alpha"])
        self.assertTrue(asked and all("&password=false" in u for u in asked), asked)
        self.assertFalse(cams.live_block({}, server.STATE.settings["cams"])["address"])

    def test_a_room_with_encryption_on_loads_nothing_and_says_why(self):
        cams.set_roster([], now=0)
        cams.command(server.STATE, {"cmd": "room", "room": "Test_Room1", "password": ""})
        page, asked = self.open()
        end = time.time() + 10
        while time.time() < end and not cams.live_block({}, server.STATE.settings["cams"])["address"]:
            time.sleep(0.2)
        page.close()
        self.assertEqual(asked, [])
        self.assertTrue(cams.live_block({}, server.STATE.settings["cams"])["address"])


@unittest.skipUnless(__import__("importlib").util.find_spec("playwright"), "Playwright isn't installed here")
class OnTheLayoutTab(unittest.TestCase):
    """Dec 17, 2026: both driver cam graphics can be moved and sized on the Layout tab, like the others."""
    @classmethod
    def setUpClass(cls):
        cls.was = dict(server.STATE.settings.get("layout") or {})
        cams.command(server.STATE, {"cmd": "room", "room": "Test_Room1"})
        cls.httpd = server.QuietServer(("127.0.0.1", 0), server.Handler)   # port 0: a free one, never 8765/8766
        threading.Thread(target=cls.httpd.serve_forever, daemon=True).start()
        from playwright.sync_api import sync_playwright
        cls.pw = sync_playwright().start()
        cls.browser = cls.pw.chromium.launch()
        cls.page = cls.browser.new_page(viewport={"width": 1920, "height": 1080})
        cls.asked = []
        cls.page.route("https://vdo.ninja/**", lambda route: (cls.asked.append(route.request.url), route.abort()))
        cls.page.goto("http://127.0.0.1:%d/overlay?layout=1&preview" % cls.httpd.server_address[1])
        cls.page.wait_for_function("window.layoutInfo && layoutInfo().camroom && layoutInfo().camroom.rect && layoutInfo().camroom.rect.w > 2", timeout=10000)

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.pw.stop()
        cls.httpd.shutdown()
        cls.httpd.server_close()
        cams.command(server.STATE, {"cmd": "room", "room": ""})
        server.STATE.update_settings({"layout": {"camroom": None, "campip": None}})

    def rect(self, wid):
        return self.page.evaluate("id => layoutInfo()[id].rect", wid)

    def test_both_are_listed_with_their_default_spots(self):
        room, pip = self.rect("camroom"), self.rect("campip")
        self.assertEqual((round(room["x"]), round(room["y"]), round(room["w"])), (160, 84, 1600))
        self.assertEqual((round(pip["x"] + pip["w"]), round(pip["y"]), round(pip["w"])), (1880, 400, 400))
        self.assertEqual(self.page.evaluate("[layoutInfo().camroom.name, layoutInfo().campip.name]"), ["Driver cams (room)", "Driver cam"])

    def test_the_room_panel_moves_and_shrinks(self):
        try:
            server.STATE.update_settings({"layout": {"camroom": {"x": 1200, "y": 300, "s": 0.5}}})
            self.page.wait_for_function("Math.round(layoutInfo().camroom.rect.w) === 800", timeout=5000)
            r = self.rect("camroom")
            self.assertEqual((round(r["x"] + r["w"] / 2), round(r["y"])), (1200, 300))    # its top middle is where it was put
        finally:
            server.STATE.update_settings({"layout": {"camroom": None}})
            self.page.wait_for_function("Math.round(layoutInfo().camroom.rect.w) === 1600", timeout=5000)

    def test_placing_them_shows_nobody_and_does_not_join_the_room(self):
        time.sleep(1.5)
        self.assertEqual(self.asked, [])


if __name__ == "__main__":
    unittest.main()
