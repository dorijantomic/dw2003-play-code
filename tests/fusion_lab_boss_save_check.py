"""Helper for tests/fusion-lab-boss-save.test.js (B063): the boss file can never lose a saved boss silently.
Works on a temporary boss file (fb.BOSS_FILE is pointed at it); prints JSON of what happened. No game data needed."""
import json, os, subprocess, sys, tempfile, threading, time
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT + "/tools")
import fusion_battle as fb

tmp = tempfile.mkdtemp(prefix="bosssave")
fb.DATA = tmp
fb.BOSS_FILE = tmp + "/fusion_lab_bosses.json"
out = {}


def add(i, pause=0.0):
    def fn(b):
        time.sleep(pause)
        b["lab_m%03dx" % i] = {"id": "lab_m%03dx" % i, "n": i}
    return fn


if len(sys.argv) > 2 and sys.argv[1] == "child":       # another process adding its bosses
    fb.DATA = os.path.dirname(sys.argv[2]); fb.BOSS_FILE = sys.argv[2]
    for k in range(10):
        fb.update_bosses(add(int(sys.argv[3]) * 100 + k, 0.002))
    sys.exit(0)

# 1. eight threads adding one boss each at once: all eight are in the file
ts = [threading.Thread(target=fb.update_bosses, args=(add(i, 0.02),)) for i in range(8)]
[t.start() for t in ts]; [t.join() for t in ts]
out["threads_kept"] = len(fb.read_bosses())

# 2. four other processes, ten bosses each, on top: 8 + 40 in the file
ps = [subprocess.Popen([sys.executable, __file__, "child", fb.BOSS_FILE, str(n + 1)]) for n in range(4)]
[p.wait() for p in ps]
out["processes_kept"] = len(fb.read_bosses())

# 3. a write keeps the file it replaced as a copy
before = open(fb.BOSS_FILE, "rb").read()
fb.update_bosses(add(999))
out["backup_is_previous"] = os.path.exists(fb.BOSS_FILE + ".bak") and open(fb.BOSS_FILE + ".bak", "rb").read() == before

# 4. a boss file that cannot be read stops every change and stays as it was
open(fb.BOSS_FILE, "w").write('{"bosses": {"lab_m1x": {"id"')       # cut off in the middle
broken = open(fb.BOSS_FILE, "rb").read()
errs = []
for name, fn in (("make", lambda: fb.update_bosses(add(5))), ("delete", lambda: fb.delete_boss("m800lab1")), ("read", fb.read_bosses)):
    try:
        fn(); errs.append(name + ": no error")
    except ValueError as e:
        errs.append(str(e))
out["broken_errors"] = errs
out["broken_untouched"] = open(fb.BOSS_FILE, "rb").read() == broken

# 5. deleting a boss that is not there writes nothing
good = {"lab_m1x": {"id": "lab_m1x"}}
os.remove(fb.BOSS_FILE)
fb.write_bosses(good)
st = os.stat(fb.BOSS_FILE)
time.sleep(0.05)
removed = fb.delete_boss("m1x_not_there")
out["delete_missing"] = {"removed": removed, "untouched": os.stat(fb.BOSS_FILE).st_mtime_ns == st.st_mtime_ns}

# 6. a write that did not land is an error, not a silent success
real_replace = os.replace
os.replace = lambda a, b: (_ for _ in ()).throw(OSError("disk full"))
try:
    fb.update_bosses(add(7)); out["failed_write"] = "no error"
except (OSError, ValueError) as e:
    out["failed_write"] = str(e)
finally:
    os.replace = real_replace
out["after_failed_write"] = sorted(fb.read_bosses())
print(json.dumps(out))
