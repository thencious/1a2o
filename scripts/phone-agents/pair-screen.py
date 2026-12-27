"""A private desktop-only pairing window. Its QR image never touches disk."""
import ctypes
import json
import os
import sys
import threading
import time
import tkinter as tk
from ctypes import wintypes


def unlocked():
    if sys.platform != "win32":
        return True
    user = ctypes.WinDLL("user32", use_last_error=True)
    user.OpenInputDesktop.restype = wintypes.HANDLE
    user.CloseDesktop.argtypes = [wintypes.HANDLE]
    desktop = user.OpenInputDesktop(0, False, 0x0001)
    if not desktop:
        return False
    user.CloseDesktop(desktop)
    return bool(user.GetForegroundWindow())


def run():
    payload = json.loads(sys.stdin.readline())
    expires = payload["expires"] / 1000
    if expires <= time.time() or not unlocked():
        return
    screen = tk.Tk()
    screen.withdraw()
    screen.title("1a2o · Pair phone")
    screen.configure(bg="#212121")
    screen.resizable(False, False)
    screen.attributes("-topmost", True)
    screen.bind("<Escape>", lambda _: screen.destroy())
    def label(text, size=10, color="#bdbdbd", bold=False):
        return tk.Label(screen, text=text, bg="#212121", fg=color,
                        font=("Segoe UI", size, "bold" if bold else "normal"))
    label("Pair your phone", 15, "#f4f4f4", True).pack(pady=(18, 4))
    label("Scan in 1a2o → Agents, then tap Pair.").pack(padx=18)
    code = tk.PhotoImage(data=payload["image"])
    tk.Label(screen, image=code, bd=0, highlightthickness=0).pack(padx=24, pady=(14, 12))
    label("Only scan with a phone you trust.", 10, "#ebebeb", True).pack()
    label("It can manage agents and schedules on this PC.").pack(padx=16)
    timer = label("")
    timer.pack(pady=(8, 15))
    screen.update_idletasks()
    width, height = screen.winfo_reqwidth(), screen.winfo_reqheight()
    screen.geometry("+%d+%d" % (max(0, (screen.winfo_screenwidth()-width)//2),
                                max(0, (screen.winfo_screenheight()-height)//2)))
    screen.deiconify()
    screen.lift()
    if sys.platform == "win32":
        window = wintypes.HWND(ctypes.windll.user32.GetParent(screen.winfo_id()))
        ctypes.windll.dwmapi.DwmSetWindowAttribute(window, 20, ctypes.byref(ctypes.c_int(1)), 4)
    stopped = threading.Event()
    def listen():
        os.read(sys.stdin.fileno(), 1)
        stopped.set()
    threading.Thread(target=listen, daemon=True).start()
    def tick():
        remaining = int(expires-time.time())
        if remaining <= 0 or stopped.is_set() or not unlocked():
            screen.destroy()
            return
        timer.config(text="One use  ·  Expires in %d:%02d" % divmod(remaining, 60))
        screen.after(400, tick)
    screen.after(100, tick)
    print("shown",flush=True)
    screen.mainloop()


if __name__ == "__main__":
    run()
