"""Launch only the upstream account-linking component, with a fresh browser profile."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

from install import DATA, TOOLS, SOURCES, NETWORKS, HIDDEN, checked, checkout, locked, status

REV="68620fdb9bfd81f8520779b55cae808b52dc6001"
ROOT=Path(__file__).resolve().parent


def prepare(log):
    exe=TOOLS/"signin"/("1a2o-signin.exe" if os.name=="nt" else "1a2o-signin")
    if exe.is_file() and (exe.parent/"complete").exists():
        return exe
    SOURCES.mkdir(parents=True,exist_ok=True)
    env=os.environ.copy()
    src=checkout("mautrix/manager",REV,env,log)
    shutil.copyfile(ROOT/"login-window.tsx",src/"src/app/App.tsx")
    preload=src/"src/preload.ts"
    main=src/"src/electron.ts"
    # Inject a scoped bootstrap only into this local, packaged renderer.
    text=main.read_text("utf8")
    if '1a2o:setup' not in text:
        text=text.replace('const createWindow = () => {', '''ipcMain.handle("1a2o:setup", e => {
          if (!mainWindow || e.senderFrame !== mainWindow.webContents.mainFrame ||
              !e.senderFrame.url.startsWith("file:")) throw Error("Invalid login window");
          return JSON.parse(process.env.ONE_A_TWO_O_ACCOUNT_LINK!);
        });
        const createWindow = () => {''')
        start=text.index("if (process.defaultApp)")
        end=text.index("if (!app.requestSingleInstanceLock()",start)
        text=text[:start]+text[end:]
        main.write_text(text,encoding="utf8")
        with preload.open("a",encoding="utf8") as dst:
            dst.write('\ncontextBridge.exposeInMainWorld("accountLink",{setup:()=>ipcRenderer.invoke("1a2o:setup")});\n')
    pkg=json.loads((src/"package.json").read_text())
    pkg.update(name="1a2o-signin",productName="1a2o-signin")
    (src/"package.json").write_text(json.dumps(pkg),encoding="utf8")
    node=shutil.which("node")
    if not node:
        raise ValueError("Node.js is required to prepare network sign-in.")
    npm=Path(node).parent/"node_modules/npm/bin/npm-cli.js"
    args=[node,str(npm)] if npm.is_file() else [shutil.which("npm")]
    checked(args+["ci","--no-audit","--no-fund"],src,env,log)
    checked(args+["run","package"],src,env,log)
    builds=list((src/"out").glob("*/"+exe.name))
    if len(builds)!=1:
        raise ValueError("The sign-in component could not be packaged.")
    if exe.parent.exists():
        os.replace(exe.parent, TOOLS/("signin-incomplete-"+str(os.getpid())))
    os.replace(builds[0].parent,exe.parent)
    (exe.parent/"complete").touch()
    return exe


def main():
    key,flow=sys.argv[1:3]
    info=NETWORKS[key]
    folder=DATA/key
    with (folder/"signin.log").open("ab") as log:
        try:
            statusfile=folder/"signin-status"
            from runtime import atomic
            statusfile.write_text("Preparing network sign-in",encoding="utf8")
            with locked(TOOLS/"signin.lock"):
                binary=prepare(log)
            token=json.loads((DATA/"host.json").read_text())["bridges"][key]["provision"]
            setup={"name":info["name"],"url":f"http://127.0.0.1:{info['port']}","flow":flow,"token":token}
            with tempfile.TemporaryDirectory(prefix="1a2o-account-") as profile:
                statusfile.write_text("Complete the network sign-in window",encoding="utf8")
                subprocess.run([str(binary),"--user-data-dir="+profile],env={**os.environ,
                    "ONE_A_TWO_O_ACCOUNT_LINK":json.dumps(setup)},stdin=subprocess.DEVNULL,
                    stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,timeout=900,check=True)
            atomic(folder/"signin-state.json",{"phase":"closed"})
        except Exception:
            from runtime import atomic
            atomic(folder/"signin-state.json",{"phase":"failed"})
            raise


if __name__=="__main__":
    if sys.argv[1:]==["--prepare"]:
        with (DATA/"signin-build.log").open("ab") as log, locked(TOOLS/"signin.lock"):
            prepare(log)
    else:
        main()
