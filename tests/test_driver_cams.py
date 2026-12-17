"""Driver cams (VDO.Ninja): which camera in the room belongs to which car. Made-up drivers only.

Dec 16, 2026: the drivers all join one VDO.Ninja room with one shared link and type their name, so the camera's
address is different every race night. The overlay reads the names in the room and finds each one's car."""
import unittest

import support  # noqa: F401  (first: throwaway data folder)
import cams


def car(idx, num, name, pos=None):
    return {"idx": idx, "num": num, "name": name, "pos": pos or idx}


CARS = [car(1, "10", "Test Alpha"), car(2, "20", "Test Bravo"), car(3, "23", "Test Charlie Jr"),
        car(4, "4", "Sam Delta"), car(5, "44", "Sam Echo")]


def room(*labels):
    return [{"id": "id%d" % k, "label": lb} for k, lb in enumerate(labels)]


class Matching(unittest.TestCase):
    def by_label(self, labels, manual=None, cars=CARS):
        return {m["label"]: m for m in cams.match(room(*labels), cars, manual or {})}

    def test_the_iracing_name_finds_the_car(self):
        m = self.by_label(["Test Alpha", "test bravo"])
        self.assertEqual((m["Test Alpha"]["idx"], m["Test Alpha"]["how"]), (1, "name"))
        self.assertEqual(m["test bravo"]["idx"], 2)             # capitals and spaces don't matter

    def test_a_number_in_front_of_the_name_is_fine(self):
        m = self.by_label(["#10 Test Alpha", "Test Charlie Jr2"])
        self.assertEqual(m["#10 Test Alpha"]["idx"], 1)
        self.assertEqual(m["Test Charlie Jr2"]["idx"], 3)       # iRacing's digit after a name

    def test_part_of_the_name_when_only_one_car_fits(self):
        m = self.by_label(["Charlie", "Sam"])
        self.assertEqual(m["Charlie"]["idx"], 3)
        self.assertIsNone(m["Sam"]["idx"])                      # two Sams: not guessed

    def test_the_car_number_alone(self):
        m = self.by_label(["20", "car 4", "99"])
        self.assertEqual((m["20"]["idx"], m["20"]["how"]), (2, "number"))
        self.assertEqual(m["car 4"]["idx"], 4)                  # 4, not 44
        self.assertIsNone(m["99"]["idx"])

    def test_the_name_wins_over_a_number(self):
        m = self.by_label(["20 Test Alpha"])                    # typed another car's number by mistake
        self.assertEqual(m["20 Test Alpha"]["idx"], 1)

    def test_somebody_who_is_not_in_the_race(self):
        m = self.by_label(["Race Director"])
        self.assertEqual((m["Race Director"]["idx"], m["Race Director"]["how"]), (None, ""))

    def test_one_camera_per_car(self):
        got = cams.match(room("Test Alpha", "Test Alpha"), CARS, {})
        self.assertEqual([g["idx"] for g in got], [1, None])

    def test_set_by_hand_wins(self):
        m = self.by_label(["Nickname", "Test Alpha"], manual={cams.key("Nickname"): "10"})
        self.assertEqual((m["Nickname"]["idx"], m["Nickname"]["how"]), (1, "hand"))
        self.assertIsNone(m["Test Alpha"]["idx"])               # the car is taken by the one set by hand

    def test_set_to_nobody_by_hand(self):
        m = self.by_label(["Test Alpha"], manual={cams.key("Test Alpha"): "-"})
        self.assertEqual((m["Test Alpha"]["idx"], m["Test Alpha"]["how"]), (None, "hand"))


class Room(unittest.TestCase):
    def test_a_pasted_link_gives_the_room_name(self):
        self.assertEqual(cams.clean_room("https://vdo.ninja/?room=Test_Room1&label"), "Test_Room1")
        self.assertEqual(cams.clean_room("  Test_Room1 "), "Test_Room1")
        self.assertEqual(cams.clean_room("https://vdo.ninja/?scene&room=Test_Room1"), "Test_Room1")

    def test_a_pasted_link_with_encryption_off_is_noticed(self):
        # Dec 17, 2026: vMix on another PC loads the overlay by a network address, where VDO.Ninja only works for a
        # room used with &password=false. Pasting the drivers' link is enough to set that.
        self.assertEqual(cams.link_password("https://vdo.ninja/?room=Test_Room1&password=false"), "false")
        self.assertEqual(cams.link_password("https://vdo.ninja/?room=Test_Room1&pw=0"), "false")
        self.assertEqual(cams.link_password("https://vdo.ninja/?room=Test_Room1&password=made-up"), "made-up")
        self.assertIsNone(cams.link_password("https://vdo.ninja/?room=Test_Room1"))
        self.assertIsNone(cams.link_password("Test_Room1"))

    def test_nothing_but_letters_digits_and_underscores_reaches_the_address(self):
        self.assertEqual(cams.clean_room('bad"room&x=<1>'), "badroomx1")

    def test_the_list_from_the_page_is_cleaned(self):
        cams.set_roster([{"id": "abc123", "label": "Test Alpha"}, {"id": "bad id!", "label": "x"}, {"id": "ok_2", "label": "<b>Test</b> Bravo" + "x" * 200},
                         "junk", {"id": "abc123", "label": "again"}], now=1000)
        got = cams.roster(now=1001)
        self.assertEqual([g["id"] for g in got], ["abc123", "ok_2"])
        self.assertLessEqual(len(got[1]["label"]), 60)

    def test_an_old_list_is_dropped(self):
        # no overlay page has reported for a while: nobody is shown as being in the room
        cams.set_roster([{"id": "abc123", "label": "Test Alpha"}], now=1000)
        self.assertEqual(cams.roster(now=1000 + cams.STALE + 1), [])

    def test_what_the_pages_get(self):
        cams.set_roster(room("Test Bravo", "Race Director"), now=1000)
        out = cams.live_block({"connected": True, "cars": CARS}, {"room": "Test_Room1", "manual": {}}, now=1001)
        self.assertEqual(out["byIdx"], {"2": "id0"})
        self.assertEqual([(g["label"], g["num"]) for g in out["list"]], [("Test Bravo", "20"), ("Race Director", "")])
        self.assertTrue(out["heard"])

    def test_a_page_opened_by_the_wrong_address_is_told_to_the_producer(self):
        # vMix on another PC loading the overlay by this PC's network address: VDO.Ninja can't work there
        class St:
            lock = __import__("threading").Condition()
            def bump(self): pass
        cams.set_roster([], now=0)                                  # no page that can read the room
        cams.command(St(), {"cmd": "address"})
        self.assertTrue(cams.live_block({"cars": CARS}, {"room": "Test_Room1"})["address"])
        cams.set_roster(room("Test Bravo"))                         # a page on the right address reports: fine again
        self.assertFalse(cams.live_block({"cars": CARS}, {"room": "Test_Room1"})["address"])

    def test_no_room_no_list(self):
        cams.set_roster(room("Test Bravo"), now=1000)
        out = cams.live_block({"connected": True, "cars": CARS}, {"room": ""}, now=1001)
        self.assertEqual((out["list"], out["byIdx"]), ([], {}))


class Commands(unittest.TestCase):
    def test_assigning_by_hand_is_kept_by_name_not_by_camera_address(self):
        settings = {"cams": {"room": "Test_Room1", "manual": {}}}
        patch = cams.assign(settings["cams"], "Nickname", "10")
        self.assertEqual(patch, {"manual": {"nickname": "10"}})
        self.assertEqual(cams.assign({"manual": {"nickname": "10"}}, "Nickname", ""), {"manual": {"nickname": None}})   # back to automatic


class RoomStaysWithItsSeries(unittest.TestCase):
    """The room is the series' own: another league's drivers must never come up on this league's broadcast."""
    @classmethod
    def setUpClass(cls):
        import profiles
        import server
        import standings
        cls.profiles, cls.server = profiles, server
        if not standings.data_snapshot()["rows"]:
            standings.set_data(["Pos", "Driver", "Pts"], [["1", "Test A", "10"]], "csv")
        profiles.init(server.STATE)
        cls.home = profiles.summary()["active"]

    def tearDown(self):
        self.profiles.command({"cmd": "switch", "id": self.home})
        for p in self.profiles.summary()["list"]:
            if p["name"].startswith("Cams Test"):
                self.profiles.command({"cmd": "delete", "id": p["id"]})
        cams.command(self.server.STATE, {"cmd": "room", "room": ""})

    def test_switching_series_switches_the_room(self):
        st = self.server.STATE
        cams.command(st, {"cmd": "room", "room": "Home_Room"})
        ok, msg = self.profiles.command({"cmd": "new", "name": "Cams Test Blank", "blank": True})
        self.assertTrue(ok, msg)
        self.assertEqual(st.settings["cams"]["room"], "")               # a new series starts with no room
        cams.command(st, {"cmd": "room", "room": "Other_Room"})
        self.profiles.command({"cmd": "switch", "id": self.home})
        self.assertEqual(st.settings["cams"]["room"], "Home_Room")
        other = next(p["id"] for p in self.profiles.summary()["list"] if p["name"] == "Cams Test Blank")
        self.profiles.command({"cmd": "switch", "id": other})
        self.assertEqual(st.settings["cams"]["room"], "Other_Room")

    def test_pasting_the_drivers_link_sets_the_room_and_encryption_off(self):
        st = self.server.STATE
        ok, msg = cams.command(st, {"cmd": "room", "room": "https://vdo.ninja/?room=Home_Room&password=false", "password": ""})
        self.assertEqual((st.settings["cams"]["room"], st.settings["cams"]["password"]), ("Home_Room", "false"))
        self.assertEqual(cams.live_block({}, st.settings["cams"])["join"], "https://vdo.ninja/?room=Home_Room&password=false")
        cams.command(st, {"cmd": "room", "room": "Home_Room", "password": ""})     # typed again without it: encryption on
        self.assertEqual(st.settings["cams"]["password"], "")
        self.assertEqual(cams.live_block({}, st.settings["cams"])["join"], "https://vdo.ninja/?room=Home_Room")

    def test_no_room_takes_both_graphics_off(self):
        st = self.server.STATE
        cams.command(st, {"cmd": "room", "room": "Home_Room"})
        st.update_settings({"show": {"cams": True, "campip": True}})
        cams.command(st, {"cmd": "room", "room": ""})
        self.assertEqual((st.settings["show"]["cams"], st.settings["show"]["campip"]), (False, False))

    def test_the_password_is_not_in_the_diagnostics_zip(self):
        import json
        import zipfile
        import diag
        st = self.server.STATE
        cams.command(st, {"cmd": "room", "room": "Home_Room", "password": "made-up-secret"})
        with zipfile.ZipFile(diag.save_zip(st.settings)) as z:
            saved = json.loads(z.read("settings.json"))
        self.assertNotIn("made-up-secret", json.dumps(saved))
        self.assertEqual(saved["cams"]["room"], "Home_Room")


if __name__ == "__main__":
    unittest.main()
