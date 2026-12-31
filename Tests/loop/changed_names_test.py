#!/usr/bin/env python3
"""Scripts/changed_names.py: the names a Stills page change touches, and the suites that name them.
    python3 Tests/loop/changed_names_test.py"""
import os, sys, unittest
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../Scripts"))
import changed_names as c


def diff(old, new):
    return "\n".join(["--- a/x", "+++ b/x", "@@ -1 +1 @@"] + ["-" + l for l in old] + ["+" + l for l in new])


class Names(unittest.TestCase):
    def test_only_the_changed_part_of_a_long_line(self):
        a = "  landGo(now){ this.landSeen(); setTimeout(done,420); } otherThing(){ this.farAway(); }"
        self.assertEqual(c.of_diff(diff([a], [a.replace("420", "200")])), {"landGo"})

    def test_markup_and_css_take_their_hook(self):
        a = '<div data-lumina="home">x</div><div data-lumina="enter" style="color:red">Enter</div>'
        self.assertEqual(c.of_diff(diff([a], [a.replace("red", "blue")])), {"@enter"})

    def test_a_comment_names_nothing(self):
        self.assertEqual(c.of_diff(diff(["  foo(){ return 1; } // see barBaz"], ["  foo(){ return 1; } // see quxQuux"])), set())

    def test_key_codes_count_and_builtins_do_not(self):
        got = c.of_diff(diff(["  onKey(e){ if(code==='KeyP') e.preventDefault(); }"], ["  onKey(e){ if(code==='KeyX') e.stopPropagation(); }"]))
        self.assertEqual(got, {"onKey", "KeyP", "KeyX"})


class Pick(unittest.TestCase):
    def test_a_hook_needs_quotes(self):
        s = {"a": """click('[data-lumina="enter"]')""", "b": "// any key to enter", "d": "", "e": ""}
        self.assertEqual(c.pick({"@enter"}, s), {"a": ["@enter"]})

    def test_too_common_everywhere_is_no_pick(self):
        self.assertIsNone(c.pick({"onKey"}, {str(i): "onKey" for i in range(12)}))

    def test_named_nowhere_is_an_empty_pick(self):
        self.assertEqual(c.pick({"brandNew"}, {"a": "x"}), {})


if __name__ == "__main__":
    unittest.main()
