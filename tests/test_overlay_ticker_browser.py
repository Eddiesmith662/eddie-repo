"""The ticker on the real overlay page, in a browser (Playwright; skipped where it isn't installed).

Nov 8, 2026, Phoenix: the producer's OBS/vMix browser (Chrome 127) left the ticker folded away when it came up at the
start. The page's check put the rows back ("rows put back on screen (fixed itself)"), but the lap and flag line above
them stayed hidden for the whole race: the check only looked at the rows. The glitch itself only happens in that older
browser, so here the line is held folded with a style rule, as the diagnostics showed it: clipped to nothing, with no
animation running.
"""
import os
import threading
import time
import unittest

import support  # noqa: F401  (first: throwaway data folder)
import replay
import server


@unittest.skipUnless(__import__("importlib").util.find_spec("playwright"), "Playwright isn't installed here")
class TickerComesBack(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        live = None
        for r, lv in replay.replay("talladega-2026-10-24-caution"):
            live = lv
            if lv.get("flag") == "green" and (lv.get("lap") or 0) >= 20:
                break                                          # racing under green, with a lap count to show
        cls.was = server.STATE.live, server.STATE.settings.get("show")
        server.STATE.set_live(live)
        cls.httpd = server.QuietServer(("127.0.0.1", 0), server.Handler)   # port 0: a free one, never 8765/8766
        cls.port = cls.httpd.server_address[1]
        threading.Thread(target=cls.httpd.serve_forever, daemon=True).start()
        from playwright.sync_api import sync_playwright
        cls.pw = sync_playwright().start()
        cls.browser = cls.pw.chromium.launch()
        cls.page = cls.browser.new_page(viewport={"width": 1920, "height": 1080})
        cls.page.goto("http://127.0.0.1:%d/overlay?preview" % cls.port)    # ?preview: not the broadcast copy

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.pw.stop()
        cls.httpd.shutdown()
        cls.httpd.server_close()
        server.STATE.set_live(cls.was[0])
        server.STATE.settings["show"] = cls.was[1]

    def ticker(self, on):
        server.STATE.update_settings({"show": {"tower": on}})

    def bring_up_stuck(self, stuck):
        """Take the ticker down, hold `stuck` folded the way OBS left it, and bring it back up."""
        self.ticker(False)
        self.page.wait_for_function("document.getElementById('tower').classList.contains('off')", timeout=5000)
        self.page.evaluate("""css => { let s = document.getElementById('stuck');
            if (!s) { s = document.createElement('style'); s.id = 'stuck'; document.head.appendChild(s); }
            s.textContent = css ? css + ' { clip-path: inset(0px 0px 100%) !important; }' : ''; }""", stuck)
        self.ticker(True)
        self.page.wait_for_function("!document.getElementById('tower').classList.contains('off')", timeout=5000)
        time.sleep(4)                                          # the check runs about 2.5 s after it comes up

    def clipped(self, sel):
        return self.page.evaluate("s => getComputedStyle(document.querySelector(s)).clipPath", sel)

    def test_the_lap_line_comes_back_with_the_rows(self):
        # tonight's case: the rows and the lap line both left folded
        self.bring_up_stuck("#tower .sub, #tRows")
        self.assertNotIn("100%", self.clipped("#tRows"))
        self.assertNotIn("100%", self.clipped("#tower .sub"))
        self.assertTrue(self.page.evaluate("document.getElementById('tSub').textContent.trim().length > 0"))

    def test_the_lap_line_comes_back_on_its_own(self):
        self.bring_up_stuck("#tower .sub")
        self.assertNotIn("100%", self.clipped("#tower .sub"))

    def test_the_title_bar_comes_back(self):
        self.bring_up_stuck("#tower .head")
        self.assertNotIn("100%", self.clipped("#tower .head"))

    def test_the_fix_is_dropped_when_the_ticker_goes_down(self):
        # the fix's inline styles would stop the line folding away next time
        self.bring_up_stuck("#tower .sub")
        self.assertIn("important", self.page.evaluate("document.querySelector('#tower .sub').getAttribute('style') || ''"))
        self.ticker(False)
        self.page.wait_for_function("document.getElementById('tower').classList.contains('off')", timeout=5000)
        self.assertNotIn("clip-path", self.page.evaluate("document.querySelector('#tower .sub').getAttribute('style') || ''"))

    def test_the_page_says_what_it_put_back(self):
        logged = []
        real = server.diag.client_error
        server.diag.client_error = lambda d: logged.append(str((d or {}).get("msg", "")))
        try:
            self.bring_up_stuck("#tower .sub")
        finally:
            server.diag.client_error = real
        # Since Dec 7, 2026 the animation guard (animguard.js) usually gets there first and says it its own way; the
        # ticker's own check is still underneath and says it the old way when it is the one that finds it.
        self.assertTrue(any("Ticker up with its lap line hidden" in m or "Ticker › sub: left hidden after coming on" in m for m in logged), logged)

    def test_the_championship_4_rows_are_gold(self):
        # Dec 14, 2026, the ARCA finale: the four title contenders stand out in the ticker; nobody else does
        live = dict(server.STATE.live)
        four = [c["idx"] for c in sorted(live["cars"], key=lambda c: c.get("pos") or 999) if c.get("pos")][1:9:2]
        try:
            server.STATE.set_live(dict(live, champ4=four))
            self.ticker(True)
            self.page.wait_for_function("document.querySelectorAll('#tRows .row.c4').length === 4", timeout=5000)
            gold = self.page.evaluate("[...document.querySelectorAll('#tRows .row.c4 .num')].map(e => e.textContent).sort()")
            nums = sorted(str(c["num"]) for c in live["cars"] if c["idx"] in four)
            self.assertEqual(gold, nums)
            self.assertEqual(self.page.evaluate("getComputedStyle(document.querySelector('#tRows .row.c4 .pos')).backgroundColor"),
                             "rgb(245, 197, 66)")
            server.STATE.set_live(live)                        # no Championship 4: the ticker as it always was
            self.page.wait_for_function("document.querySelectorAll('#tRows .row.c4').length === 0", timeout=5000)
        finally:
            server.STATE.set_live(live)

    def test_a_small_field_keeps_the_ticker_at_its_full_height(self):
        # Dec 19, 2026: with 5 to 10 cars the ticker was so short that the telemetry box, which rises over its bottom,
        # covered all of it. The ticker now stays as tall as its "Rows shown" (20), with empty rows under the field.
        live = dict(server.STATE.live)
        small = sorted((c for c in live["cars"] if c.get("pos")), key=lambda c: c["pos"])[:6]
        full = int(server.STATE.settings.get("towerRows") or 20) * 34
        try:
            server.STATE.set_live(dict(live, cars=small, camCarIdx=small[0]["idx"]))
            self.ticker(True)
            self.page.wait_for_function("h => document.getElementById('tRows').style.height === h + 'px'", arg=full, timeout=5000)
            self.assertEqual(self.page.evaluate("document.querySelectorAll('#tRows .row').length"), 6)
            server.STATE.update_settings({"show": {"telemetry": True}})
            self.page.wait_for_function("document.getElementById('telem').classList.contains('on')", timeout=5000)
            time.sleep(0.8)
            # the telemetry box starts below the last car's row
            gap = self.page.evaluate("""() => { const rows = [...document.querySelectorAll('#tRows .row')];
                return document.getElementById('telem').getBoundingClientRect().top - Math.max(...rows.map(r => r.getBoundingClientRect().bottom)); }""")
            self.assertGreaterEqual(gap, 0)
        finally:
            server.STATE.update_settings({"show": {"telemetry": False}})
            server.STATE.set_live(live)

    def test_a_ticker_that_came_up_fine_is_left_alone(self):
        self.bring_up_stuck("")
        self.assertEqual(self.page.evaluate("document.querySelector('#tower .sub').getAttribute('style') || ''"), "")


@unittest.skipUnless(__import__("importlib").util.find_spec("playwright"), "Playwright isn't installed here")
class TitleFits(unittest.TestCase):
    """Nov 15, 2026: a race name too long for the ticker's title bar was cut off with "…" (F.O.E. GRAND NATIONAL
    SERIES). The title is drawn smaller until it fits instead."""
    LONG = "F.O.E. GRAND NATIONAL SERIES"

    @classmethod
    def setUpClass(cls):
        live = None
        for r, lv in replay.replay("talladega-2026-10-24-caution"):
            live = lv
            if lv.get("flag") == "green" and (lv.get("lap") or 0) >= 20:
                break
        cls.was = server.STATE.live, server.STATE.settings.get("show"), server.STATE.settings.get("raceName")
        server.STATE.set_live(live)
        server.STATE.update_settings({"show": {"tower": True}, "raceName": "Test League"})
        cls.httpd = server.QuietServer(("127.0.0.1", 0), server.Handler)   # port 0: a free one, never 8765/8766
        cls.port = cls.httpd.server_address[1]
        threading.Thread(target=cls.httpd.serve_forever, daemon=True).start()
        from playwright.sync_api import sync_playwright
        cls.pw = sync_playwright().start()
        cls.browser = cls.pw.chromium.launch()
        cls.page = cls.browser.new_page(viewport={"width": 1920, "height": 1080})
        cls.page.goto("http://127.0.0.1:%d/overlay?preview" % cls.port)    # ?preview: not the broadcast copy
        cls.page.wait_for_function("!document.getElementById('tower').classList.contains('off')", timeout=5000)

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.pw.stop()
        cls.httpd.shutdown()
        cls.httpd.server_close()
        server.STATE.set_live(cls.was[0])
        server.STATE.settings["show"] = cls.was[1]
        server.STATE.settings["raceName"] = cls.was[2]

    def title(self, text):
        """Set the race name, and read the title bar once it shows it: its text room, the width the text needs, the
        size it's drawn at and the bar's height."""
        server.STATE.update_settings({"raceName": text})
        self.page.wait_for_function("t => document.getElementById('tHead').textContent === t.toUpperCase() || "
                                    "document.getElementById('tHead').textContent === t", arg=text, timeout=5000)
        time.sleep(0.3)
        return self.page.evaluate("""() => { const h = document.getElementById('tHead'), cs = getComputedStyle(h);
            return { room: h.clientWidth, need: h.scrollWidth, size: parseFloat(cs.fontSize), height: h.offsetHeight }; }""")

    def test_a_long_race_name_is_drawn_smaller_until_it_fits(self):
        short = self.title("Test League")
        self.assertEqual(short["size"], 21)
        long = self.title(self.LONG)
        self.assertLessEqual(long["need"], long["room"], "the whole title is on the bar, nothing cut off")
        self.assertLess(long["size"], 21)
        self.assertGreaterEqual(long["size"], 12)
        self.assertEqual(long["height"], short["height"], "the bar keeps its height, so the rows under it don't move")

    def test_a_short_race_name_is_back_at_full_size(self):
        self.title(self.LONG)
        again = self.title("Test League")
        self.assertEqual(again["size"], 21)

    def test_a_name_too_long_for_the_smallest_size_stops_there(self):
        huge = self.title("Test League Of Very Long Names Championship Series Presented By Test Sponsor")
        self.assertEqual(huge["size"], 12)          # past that it ends in "…" as before


if __name__ == "__main__":
    unittest.main()
