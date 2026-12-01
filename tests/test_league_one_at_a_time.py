"""The overlay asks the league site one thing at a time with this PC's sign-in, and a signed-out overlay that is
already open can sign in again from the Setup tab.

Auto Club Speedway, Nov 30, 2026 (ARCA): at start-up the overlay asked the site two things in the same second with the
same sign-in (may this PC use the overlay, and the announcer code). The first was answered ok and the overlay opened;
the second was answered "the site doesn't recognise this sign-in", and from then on the site had forgotten this PC. The
race's results were saved and queued but couldn't be sent, and the control panel had no way to sign in again without
closing the overlay (the button was only on the start-up screen).
Made-up names only."""
import os
import shutil
import threading
import time
import unittest

import support  # noqa: F401  (first: throwaway data folder)
import leagueupload as lu
import server
from test_league_signin import Site, TOKEN, KEY, wait


class Answer:
    status = 200

    def read(self):
        return b'{"ok": true}'


class SlowSite:
    """Stands in for the internet: each request takes a moment, and it counts how many are in flight at once."""
    def __init__(self):
        self.lock, self.now, self.most, self.seen = threading.Lock(), 0, 0, []

    def __call__(self, req, timeout=15):
        with self.lock:
            self.now += 1
            self.most = max(self.most, self.now)
            self.seen.append(req.full_url.rsplit("/", 1)[-1])
        time.sleep(0.15)
        with self.lock:
            self.now -= 1
        return Answer()


class OneThingAtATime(unittest.TestCase):
    def setUp(self):
        self.real = lu.net.urlopen
        self.site = lu.net.urlopen = SlowSite()

    def tearDown(self):
        lu.net.urlopen = self.real

    def together(self, *calls):
        threads = [threading.Thread(target=lu._request, args=c) for c in calls]
        for t in threads:
            t.start()
        for t in threads:
            t.join(5)

    def test_two_requests_with_the_sign_in_never_overlap(self):
        self.together(("/api/overlay/check", TOKEN), ("/api/overlay/announcer", TOKEN, {"show": ""}), ("/api/overlay/calls/1", TOKEN))
        self.assertEqual(len(self.site.seen), 3)
        self.assertEqual(self.site.most, 1)

    def test_requests_without_the_sign_in_dont_wait_behind_it(self):
        # the sign-in's own code and polling (no key) and an overlay key: nothing at the site for them to trip over
        self.together(("/api/overlay/check", TOKEN), ("/api/overlay/link/poll", "", {"poll": "p"}), ("/api/overlay/results", KEY, {}))
        self.assertEqual(self.site.most, 3)


@unittest.skipUnless(__import__("importlib").util.find_spec("playwright"), "Playwright isn't installed here")
class SignInFromTheSetupTab(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.real = (lu._request, lu.POLL_EVERY, lu.ON_SIGNED_IN, lu._log, server.STATE)
        cls.site = Site()
        lu._request, lu.POLL_EVERY, lu._log = cls.site, 0.05, lambda m: None
        server.STATE = server.State()
        lu.ON_SIGNED_IN = server.league_upload_signed_in
        lu._stored["key"] = None
        if os.path.exists(lu.KEY_FILE):
            os.remove(lu.KEY_FILE)
        shutil.rmtree(lu.DIR, ignore_errors=True)
        lu.configure({"on": False, "key": ""})
        cls.httpd = server.QuietServer(("127.0.0.1", 0), server.Handler)   # port 0: a free one, never 8765/8766
        cls.port = cls.httpd.server_address[1]
        threading.Thread(target=cls.httpd.serve_forever, daemon=True).start()
        from playwright.sync_api import sync_playwright
        cls.pw = sync_playwright().start()
        cls.browser = cls.pw.chromium.launch()
        cls.page = cls.browser.new_page(viewport={"width": 1600, "height": 1000})
        cls.page.goto("http://127.0.0.1:%d/control" % cls.port)
        cls.page.click('#nav button[data-tab="setup"]')
        cls.page.wait_for_selector("#luSetup", timeout=10000)

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.pw.stop()
        cls.httpd.shutdown()
        cls.httpd.server_close()
        shutil.rmtree(lu.DIR, ignore_errors=True)
        lu.cancel_sign_in()
        lu._request, lu.POLL_EVERY, lu.ON_SIGNED_IN, lu._log, server.STATE = cls.real
        lu._stored["key"] = None
        if os.path.exists(lu.KEY_FILE):
            os.remove(lu.KEY_FILE)
        lu.configure({"on": False, "key": ""})

    def test_an_open_overlay_that_isnt_signed_in_can_sign_in_there(self):
        p = self.page
        p.wait_for_function("document.getElementById('luWho').textContent === 'Not signed in'", timeout=5000)
        self.assertTrue(p.is_visible("#luSignIn"))
        self.assertFalse(p.is_visible("#luSignOut"))
        p.click("#luSignIn")
        # the code to check on the site's page, and the button gone while it waits
        p.wait_for_function("document.getElementById('luCode').textContent.includes('ABCD-EFGH')", timeout=5000)
        self.assertFalse(p.is_visible("#luSignIn"))
        self.site.allowed = True                      # the producer presses Allow on the site
        p.wait_for_function("document.getElementById('luWho').textContent === 'Signed in as Producer Pat'", timeout=5000)
        self.assertFalse(p.is_visible("#luSignIn"))
        self.assertFalse(p.is_visible("#luCode"))
        self.assertTrue(p.is_visible("#luSignOut"))
        self.assertTrue(wait(lambda: lu.token() == TOKEN))


if __name__ == "__main__":
    unittest.main()
