#!/usr/bin/env python3
"""B081: the stage cache key holds everything a stage's output depends on. A build with the cache that an older build filled must be
byte-identical to a build with an empty cache, also when a hand-marked piece (part_overrides.json) changed in between. Private; needs the disc models.
Run: python3 test_fuse_cache_key.py"""
import hashlib, json, os, shutil, sys, tempfile, unittest
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import fuse
from test_fuse_bones import build, clean, have

OUT = "m899ck1"
ARGS = ("--base", "m005grey", "--part", "arms", "--side", "left", "--donor", "m369duke")


def digest(out):
    m = json.load(open("%s/%s/anim.json" % (fuse.FUS, out))); m["folder"] = "x"
    return hashlib.sha1(json.dumps(m, sort_keys=True).encode()).hexdigest()


@unittest.skipUnless(have("m005grey", "m369duke"), "disc models not present")
class CacheKey(unittest.TestCase):
    def setUp(self):
        self.cache = tempfile.mkdtemp(prefix="ck_"); self.oldc = fuse.CACHE; fuse.CACHE = self.cache
        self.tmp = tempfile.NamedTemporaryFile("w", suffix=".json", delete=False); self.tmp.close()
        self.old = os.environ.get("FUSE_OVERRIDES"); os.environ["FUSE_OVERRIDES"] = self.tmp.name
    def tearDown(self):
        fuse.CACHE = self.oldc; shutil.rmtree(self.cache, ignore_errors=True)
        if self.old is None: os.environ.pop("FUSE_OVERRIDES", None)
        else: os.environ["FUSE_OVERRIDES"] = self.old
        os.unlink(self.tmp.name); clean(OUT)

    def set_overrides(self, ov):
        with open(self.tmp.name, "w") as f: json.dump(ov, f)

    def test_changed_hand_marked_piece_is_not_replayed_from_an_older_build(self):
        self.set_overrides({}); build(*ARGS, "--out", OUT); first = digest(OUT)
        self.set_overrides({"m005grey": {"arms-left": [4, 5]}, "m369duke": {"arms-left": [11, 12, 13, 14]}})
        build(*ARGS, "--out", OUT); cached = digest(OUT)
        fuse.CACHE = tempfile.mkdtemp(prefix="ck2_")
        try: build(*ARGS, "--out", OUT); fresh = digest(OUT)
        finally: shutil.rmtree(fuse.CACHE, ignore_errors=True); fuse.CACHE = self.cache
        self.assertNotEqual(first, fresh, "the override must change this build, else the test proves nothing")
        self.assertEqual(cached, fresh)

    def test_data_stamp_follows_the_models_own_entries_only(self):
        self.set_overrides({"m369duke": {"head": [5, 6]}}); a = fuse.data_stamp("m369duke"); b = fuse.data_stamp("m005grey")
        self.set_overrides({"m369duke": {"head": [5, 6, 7]}})
        self.assertNotEqual(a, fuse.data_stamp("m369duke")); self.assertEqual(b, fuse.data_stamp("m005grey"))

    def test_source_hash_covers_the_modules_fuse_imports(self):
        self.assertIn(hashlib.sha1(open(os.path.join(HERE, "fk.py"), "rb").read()).hexdigest(), fuse.SRC_PARTS)


if __name__ == "__main__": unittest.main()
