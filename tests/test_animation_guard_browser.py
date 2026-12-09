"""The animation guard (static/animguard.js) on the real pages, in a browser (Playwright; skipped where it isn't installed).

Chicagoland, Dec 7, 2026: in vMix's built-in browser the first few Broadcast team graphics of the night didn't finish
coming on and stayed that way until the input was refreshed, with nothing in the log: only the ticker, the results
board and Biggest movers were checked after they came up, each added after it had gone wrong on air. The guard watches
every animation on both pages instead. The glitch itself only happens in those older browsers, so here a part is held
folded with a style rule, the way the ticker's diagnostics showed it (Phoenix, Nov 8): clipped to nothing, with no
animation running. Made-up names only."""
import threading
import time
import unittest

import support  # noqa: F401  (first: throwaway data folder)
import replay
import server
import standings

HOLD = """css => { let s = document.getElementById('stuck');
    if (!s) { s = document.createElement('style'); s.id = 'stuck'; document.head.appendChild(s); }
    s.textContent = css; }"""
PLAYWRIGHT = __import__("importlib").util.find_spec("playwright")


class Browser(unittest.TestCase):
    URL = ""

    @classmethod
    def setUpClass(cls):
        cls.httpd = server.QuietServer(("127.0.0.1", 0), server.Handler)   # port 0: a free one, never 8765/8766
        cls.port = cls.httpd.server_address[1]
        threading.Thread(target=cls.httpd.serve_forever, daemon=True).start()
        from playwright.sync_api import sync_playwright
        cls.pw = sync_playwright().start()
        cls.browser = cls.pw.chromium.launch()
        cls.page = cls.browser.new_page(viewport={"width": 1920, "height": 1080})
        cls.page.goto("http://127.0.0.1:%d%s" % (cls.port, cls.URL))

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.pw.stop()
        cls.httpd.shutdown()
        cls.httpd.server_close()

    def setUp(self):
        self.logged = []
        real = server.diag.client_error
        server.diag.client_error = lambda d: self.logged.append(str((d or {}).get("msg", "")))
        self.addCleanup(lambda: setattr(server.diag, "client_error", real))

    def said(self, text):
        return any(text in m for m in self.logged)

    def clip(self, sel):
        return self.page.evaluate("s => getComputedStyle(document.querySelector(s)).clipPath", sel)

    def style(self, sel):
        return self.page.evaluate("s => document.querySelector(s).getAttribute('style') || ''", sel)


@unittest.skipUnless(PLAYWRIGHT, "Playwright isn't installed here")
class BroadcastTeam(Browser):
    URL = "/team"

    @classmethod
    def setUpClass(cls):
        standings.command("teamText", {"title": "BROADCASTING TEAM",
                                       "people": [["Pat Example", "Lead Commentary"], ["Sam Sample", "Co-Commentary"], ["Lee Tester", "Producer"]]})
        standings.command("teamHide", {})
        super().setUpClass()
        cls.page.wait_for_function("document.querySelectorAll('#tbody .tm').length === 3", timeout=10000)

    @classmethod
    def tearDownClass(cls):
        standings.command("teamHide", {})
        super().tearDownClass()

    def take_down(self):
        standings.command("teamHide", {})
        self.page.wait_for_function("getComputedStyle(document.getElementById('team')).visibility === 'hidden'", timeout=6000)

    def bring_up(self, stuck=""):
        self.take_down()
        self.page.evaluate(HOLD, stuck + " { clip-path: inset(0px 0px 100%) !important; }" if stuck else "")
        standings.command("teamShow", {})
        self.page.wait_for_function("getComputedStyle(document.getElementById('team')).visibility === 'visible'", timeout=5000)
        time.sleep(4.2)                                        # the guard looks once each part should have landed

    def test_the_names_come_back_when_their_box_is_left_folded(self):
        self.bring_up("#tbody")
        self.assertNotIn("100%", self.clip("#tbody"))
        self.assertTrue(self.said("Broadcast team › tbody: left hidden after coming on (clip-path inset(0px 0px 100%)): put on screen"), self.logged)
        self.assertTrue(self.said("browser "), self.logged)
        self.assertFalse(self.said("still hidden"), self.logged)

    def test_the_title_bar_comes_back(self):
        self.bring_up("#thead")
        self.assertNotIn("100%", self.clip("#thead"))
        self.assertTrue(self.said("Broadcast team › thead: left hidden after coming on"), self.logged)

    def test_one_that_came_up_fine_is_left_alone(self):
        self.bring_up()
        self.assertEqual(self.logged, [])
        for sel in ("#thead", "#tbody", "#tbar", "#ttitle"):
            self.assertEqual(self.style(sel), "", sel)

    def test_a_part_put_back_is_let_go_when_the_graphic_goes_off(self):
        self.bring_up("#tbody")
        self.assertIn("important", self.style("#tbody"))
        self.page.evaluate(HOLD, "")
        self.take_down()
        self.assertNotIn("important", self.style("#tbody"))

    def test_one_that_doesnt_finish_going_off_is_taken_off(self):
        # the way off ends by hiding the box when its last animation finishes; if that never comes the box would stay
        # up, half folded, until the input was refreshed
        self.bring_up()
        self.page.evaluate("""() => { window._wasAnimate = Element.prototype.animate;
            Element.prototype.animate = function () { const a = window._wasAnimate.apply(this, arguments); a.pause(); return a; }; }""")
        try:
            standings.command("teamHide", {})
            time.sleep(3.2)
            self.assertEqual(self.page.evaluate("getComputedStyle(document.getElementById('team')).visibility"), "hidden")
        finally:
            self.page.evaluate("() => { Element.prototype.animate = window._wasAnimate; }")
        self.assertTrue(self.said("its animation didn't finish"), self.logged)
        self.assertTrue(self.said("finished by the page"), self.logged)


@unittest.skipUnless(PLAYWRIGHT, "Playwright isn't installed here")
class OverlayPage(Browser):
    """Graphics on the main overlay page that never had a check of their own."""
    URL = "/overlay?preview"                                   # ?preview: not the broadcast copy

    @classmethod
    def setUpClass(cls):
        live = None
        for r, lv in replay.replay("talladega-2026-10-24-caution"):
            live = lv
            if lv.get("flag") == "green" and (lv.get("lap") or 0) >= 20:
                break
        cls.was = server.STATE.live, dict(server.STATE.settings.get("show") or {})
        server.STATE.set_live(live)
        server.STATE.update_settings({"show": {"logo": True}})
        super().setUpClass()
        cls.page.wait_for_function("window.AnimGuard && !document.getElementById('logo').classList.contains('off')", timeout=10000)

    @classmethod
    def tearDownClass(cls):
        super().tearDownClass()
        server.STATE.set_live(cls.was[0])
        server.STATE.settings["show"] = cls.was[1]

    def logo(self, on):
        server.STATE.update_settings({"show": {"logo": on}})
        self.page.wait_for_function("on => document.getElementById('logo').classList.contains('off') !== on", arg=on, timeout=6000)

    def bring_up(self, stuck=""):
        self.logo(False)
        self.page.evaluate(HOLD, stuck)
        self.logo(True)
        time.sleep(3.2)

    def test_the_logo_plate_comes_back_when_left_wiped_away(self):
        # what going off leaves behind (wiped away to the right), still there after it has come back on
        self.bring_up("#logo .plate { clip-path: inset(0px 0px 0px 100%) !important; }")
        self.assertNotIn("100%", self.clip("#logo .plate"))
        self.assertTrue(self.said("VSPEED logo › plate: left hidden after coming on"), self.logged)

    def test_a_part_left_see_through_or_squashed_flat_comes_back(self):
        self.bring_up("#logo .plate img { opacity: 0 !important; } #logo .accent { transform: scaleX(0) !important; }")
        self.assertEqual(self.page.evaluate("getComputedStyle(document.querySelector('#logo .plate img')).opacity"), "1")
        self.assertTrue(self.said("left hidden after coming on (opacity 0)"), self.logged)
        self.assertTrue(self.said("VSPEED logo › accent: left hidden after coming on (transform matrix(0"), self.logged)

    def test_a_logo_that_came_up_fine_is_left_alone(self):
        self.bring_up()
        self.assertEqual(self.logged, [])
        self.assertNotIn("important", self.style("#logo .plate"))

    def test_nothing_is_put_on_screen_for_a_graphic_that_is_off(self):
        # turned off again before the guard looks: the part is hidden because its graphic is, and stays that way
        self.logo(False)
        self.page.evaluate(HOLD, "#logo .plate { clip-path: inset(0px 0px 0px 100%) !important; }")
        self.logo(True)
        time.sleep(0.4)
        self.logo(False)
        time.sleep(3.2)
        self.assertEqual(self.logged, [])
        self.assertNotIn("important", self.style("#logo .plate"))
        self.page.evaluate(HOLD, "")

    def test_the_guard_is_there_on_both_pages(self):
        self.assertTrue(self.page.evaluate("!!window.AnimGuard && AnimGuard.names.tower === 'Ticker'"))


if __name__ == "__main__":
    unittest.main()
