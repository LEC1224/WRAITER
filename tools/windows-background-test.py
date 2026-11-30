"""Run a Node GUI test on a private Windows desktop without changing the input desktop."""
import ctypes as ct
from ctypes import wintypes as win
import msvcrt
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import uuid

user = ct.WinDLL("user32", use_last_error=True)
kernel = ct.WinDLL("kernel32", use_last_error=True)


class StartupInfo(ct.Structure):
    _fields_ = [
        ("cb", win.DWORD), ("lpReserved", win.LPWSTR), ("lpDesktop", win.LPWSTR), ("lpTitle", win.LPWSTR),
        *[(name, win.DWORD) for name in ("dwX", "dwY", "dwXSize", "dwYSize", "dwXCountChars", "dwYCountChars", "dwFillAttribute", "dwFlags")],
        ("wShowWindow", win.WORD), ("cbReserved2", win.WORD), ("lpReserved2", win.LPVOID),
        ("hStdInput", win.HANDLE), ("hStdOutput", win.HANDLE), ("hStdError", win.HANDLE)
    ]


class ProcessInfo(ct.Structure):
    _fields_ = [("process", win.HANDLE), ("thread", win.HANDLE), ("pid", win.DWORD), ("tid", win.DWORD)]


def api(library, name, result, *arguments):
    function = getattr(library, name)
    function.restype = result
    function.argtypes = arguments
    return function


create_desktop = api(user, "CreateDesktopW", win.HANDLE, win.LPCWSTR, win.LPCWSTR, win.LPVOID, win.DWORD, win.DWORD, win.LPVOID)
close_desktop = api(user, "CloseDesktop", win.BOOL, win.HANDLE)
thread_desktop = api(user, "GetThreadDesktop", win.HANDLE, win.DWORD)
window_thread = api(user, "GetWindowThreadProcessId", win.DWORD, win.HWND, ct.POINTER(win.DWORD))
thread_id = api(kernel, "GetCurrentThreadId", win.DWORD)
object_info = api(user, "GetUserObjectInformationW", win.BOOL, win.HANDLE, ct.c_int, win.LPVOID, win.DWORD, ct.POINTER(win.DWORD))
create_process = api(kernel, "CreateProcessW", win.BOOL, win.LPCWSTR, win.LPWSTR, win.LPVOID, win.LPVOID,
                     win.BOOL, win.DWORD, win.LPVOID, win.LPCWSTR, ct.POINTER(StartupInfo), ct.POINTER(ProcessInfo))
wait = api(kernel, "WaitForSingleObject", win.DWORD, win.HANDLE, win.DWORD)
exit_code = api(kernel, "GetExitCodeProcess", win.BOOL, win.HANDLE, ct.POINTER(win.DWORD))
close_handle = api(kernel, "CloseHandle", win.BOOL, win.HANDLE)


def run_on(desktop, args):
    startup, child = StartupInfo(), ProcessInfo()
    startup.cb = ct.sizeof(startup)
    startup.lpDesktop = desktop
    startup.dwFlags = 0x100 | 0x80  # STARTF_USESTDHANDLES, STARTF_FORCEOFFFEEDBACK
    with open(os.devnull, "rb") as stdin, tempfile.TemporaryFile() as output:
        for stream in (stdin, output):
            os.set_inheritable(stream.fileno(), True)
        startup.hStdInput = msvcrt.get_osfhandle(stdin.fileno())
        startup.hStdError = startup.hStdOutput = msvcrt.get_osfhandle(output.fileno())
        command = ct.create_unicode_buffer(subprocess.list2cmdline(args))
        if not create_process(args[0], command, None, None, True, subprocess.CREATE_NO_WINDOW,
                              None, None, ct.byref(startup), ct.byref(child)):
            raise ct.WinError(ct.get_last_error())
        close_handle(child.thread)
        try:
            while True:
                status = wait(child.process, 500)
                if status == 0:  # WAIT_OBJECT_0
                    break
                if status != 258:  # WAIT_TIMEOUT
                    raise ct.WinError(ct.get_last_error())
            result = win.DWORD()
            if not exit_code(child.process, ct.byref(result)):
                raise ct.WinError(ct.get_last_error())
        except KeyboardInterrupt:
            subprocess.run(["taskkill", "/PID", str(child.pid), "/T", "/F"],
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, creationflags=subprocess.CREATE_NO_WINDOW)
            raise
        finally:
            close_handle(child.process)
        output.seek(0)
        shutil.copyfileobj(output, sys.stdout.buffer)
        sys.stdout.buffer.flush()
        return result.value


def check_desktop(expected, tid):
    name, length = ct.create_unicode_buffer(256), win.DWORD()
    if not object_info(thread_desktop(tid), 2, name, ct.sizeof(name), ct.byref(length)):
        raise ct.WinError(ct.get_last_error())
    if name.value != expected:
        print("Desktop inheritance failed. Expected %s, got %s." % (expected, name.value), file=sys.stderr)
        return 1
    return 0


def main():
    if sys.argv[1:2] == ["--check-desktop"]:
        return check_desktop(sys.argv[2], thread_id())
    if sys.argv[1:2] == ["--check-window"]:
        hwnd = int.from_bytes(bytes.fromhex(sys.argv[2]), "little")
        tid = window_thread(hwnd, None)
        if not tid:
            raise ct.WinError(ct.get_last_error())
        return check_desktop(os.environ["WRAITER_TEST_DESKTOP"], tid)
    if len(sys.argv) < 2:
        sys.exit("Usage: python tools/windows-background-test.py NODE-SCRIPT [arguments ...]")
    node = shutil.which("node")
    if not node:
        sys.exit("Node.js was not found.")
    name = "WRAITER-test-" + uuid.uuid4().hex
    # Read, write, enumerate, and create windows and menus on this desktop.
    desktop = create_desktop(name, None, None, 0, 0xC7, None)
    if not desktop:
        raise ct.WinError(ct.get_last_error())
    try:
        os.environ["WRAITER_TEST_DESKTOP"] = name
        os.environ["WRAITER_TEST_PYTHON"] = sys.executable
        # Verify the desktop of a child of Node before allowing the GUI to launch.
        # Both the probe and the real harness use libuv to create their children.
        probe = """
            const { spawnSync } = require('node:child_process');
            const result = spawnSync(process.argv[1], process.argv.slice(2), { windowsHide: true });
            if (result.stdout) process.stdout.write(result.stdout);
            if (result.stderr) process.stderr.write(result.stderr);
            if (result.error) console.error(result.error.message);
            process.exit(result.status ?? 1);
        """
        if run_on(name, [node, "-e", probe, sys.executable, str(Path(__file__).resolve()), "--check-desktop", name]):
            sys.exit("Background desktop could not be verified. The UI test was not started.")
        print("Running on private desktop " + name, flush=True)
        return run_on(name, [node, *sys.argv[1:]])
    finally:
        close_desktop(desktop)


if __name__ == "__main__":
    sys.exit(main())
