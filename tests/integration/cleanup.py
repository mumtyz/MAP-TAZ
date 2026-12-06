import os, signal
me = os.getpid()
pats = ("run_phase3.py", "run2.py", "next/dist/bin/next", "next-server", "/opt/postgrest/postgrest", "spike")
for pid in filter(str.isdigit, os.listdir("/proc")):
    pid = int(pid)
    if pid == me: continue
    try:
        cmd = open(f"/proc/{pid}/cmdline", "rb").read().replace(b"\0", b" ").decode(errors="ignore")
    except OSError: continue
    if "cleanup.py" in cmd: continue
    if any(p in cmd for p in pats):
        try: os.kill(pid, signal.SIGKILL); print("killed", pid, cmd[:80])
        except OSError: pass
