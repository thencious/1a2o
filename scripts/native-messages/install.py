"""Prepare a pinned native bridge on demand, without changing the OS."""
import contextlib
import csv
import hashlib
import json
import os
from pathlib import Path
import platform
import shutil
import subprocess
import sys
import time
from tempfile import TemporaryDirectory
from presence_overlay import build_flags
import urllib.request
import zipfile

ROOT=Path(__file__).resolve().parents[2]
DATA=ROOT/".context"/"native-messages"
TOOLS=ROOT.parent/"tools"/"1a2o-bridges"
BIN=TOOLS/"bin"
SOURCES=TOOLS/"src"
NETWORKS=json.loads(Path(__file__).with_name("networks.json").read_text("utf8"))
HIDDEN=getattr(subprocess,"CREATE_NO_WINDOW",0)
EXT=".exe" if os.name=="nt" else ""


@contextlib.contextmanager
def locked(path):
    with path.open("a+b") as f:
        f.seek(0)
        if os.name=="nt":
            import msvcrt
            while True:
                try:
                    msvcrt.locking(f.fileno(),msvcrt.LK_NBLCK,1)
                    break
                except OSError:
                    time.sleep(1)
        else:
            import fcntl
            fcntl.flock(f,fcntl.LOCK_EX)
        yield


def protect_data():
    DATA.mkdir(mode=0o700, parents=True, exist_ok=True)
    if os.name != "nt":
        DATA.chmod(0o700)
        return
    with locked(DATA / ".permissions.lock"):
        if (DATA / ".private").is_file():
            return
        row = subprocess.check_output(["whoami", "/user", "/fo", "csv", "/nh"],
                                      text=True, creationflags=HIDDEN)
        sid = next(csv.reader(row.splitlines()))[-1]
        if not sid.startswith("S-1-"):
            raise RuntimeError("Could not identify the Windows messaging owner")
        subprocess.run(["icacls", str(DATA), "/inheritance:r", "/grant:r",
                        "*" + sid + ":(OI)(CI)F", "*S-1-5-18:(OI)(CI)F"],
                       check=True, creationflags=HIDDEN, stdout=subprocess.DEVNULL)
        (DATA / ".private").touch()


def status(folder,phase,detail):
    dst=folder/"install.json"
    tmp=dst.with_suffix(".tmp")
    tmp.write_text(json.dumps({"phase":phase,"detail":detail}),encoding="utf8")
    os.replace(tmp,dst)


def checked(args,cwd,env,log,timeout=1800):
    subprocess.run([str(a) for a in args],cwd=cwd,env=env,stdout=log,stderr=subprocess.STDOUT,
                   timeout=timeout,check=True,creationflags=HIDDEN)


def windows_tool(url,digest,exe):
    target=TOOLS/exe
    if target.is_file():
        return target
    archive=TOOLS/(url.rsplit("/",1)[1]+".download")
    with urllib.request.urlopen(url,timeout=120) as response, archive.open("wb") as out:
        shutil.copyfileobj(response,out)
    with archive.open("rb") as src:
        if hashlib.file_digest(src,"sha256").hexdigest()!=digest:
            raise ValueError("The downloaded build tool failed its integrity check.")
    with zipfile.ZipFile(archive) as z:
        z.extractall(TOOLS)
    archive.unlink()
    return target


def build_env():
    env=os.environ.copy()
    if os.name=="nt" and platform.machine().lower() in ("amd64","x86_64"):
        go=windows_tool("https://go.dev/dl/go1.27.4.windows-amd64.zip",
            "178ab98950ac69ab25069307dc6ade79f3816e414cce95b4da166a115cde1e7e","go/bin/go.exe")
        ver="llvm-mingw-20261117-ucrt-x86_64"
        cc=windows_tool("https://github.com/mstorsjo/llvm-mingw/releases/download/20261117/"+ver+".zip",
            "4d002e330a0f703625aa5ccbc37e96f8f824413e163bfc7336774aabd2c3a412",ver+"/bin/gcc.exe")
        env.update(CC=str(cc),PATH=str(go.parent)+os.pathsep+str(cc.parent)+os.pathsep+env["PATH"])
    else:
        go=shutil.which("go")
        if not go:
            raise ValueError("Install the Go and C toolchains on the messaging host.")
    return go,env


def checkout(repo,ref,env,log):
    folder=SOURCES/(repo.replace("/","-")+"-"+ref)
    if not (folder/".1a2o-ready").exists():
        folder.mkdir(exist_ok=True)
        checked(["git","init","-q"],folder,env,log)
        checked(["git","fetch","-q","--depth=1","https://github.com/"+repo+".git",ref],folder,env,log)
        checked(["git","checkout","-q","--detach","FETCH_HEAD"],folder,env,log)
        (folder/".1a2o-ready").touch()
    return folder


def install(key, prepare_only=False, binary_only=False):
    os.umask(0o077)
    info=NETWORKS[key]
    if "port" not in info:
        raise ValueError(info["reason"])
    protect_data()
    folder=DATA/key
    for p in [folder,BIN,SOURCES]:
        p.mkdir(mode=0o700,parents=True,exist_ok=True)
    with locked(folder/"install.lock"), (folder/"install.log").open("ab") as log:
        try:
            if not binary_only: status(folder,"preparing","Preparing local messaging")
            target=BIN/(info.get("binary",key)+EXT)
            with locked(TOOLS/"setup.lock"):
                go,env=build_env()
                if not all((BIN/(n+EXT)).exists() for n in ["dendrite","generate-config","generate-keys"]):
                    src=checkout("element-hq/dendrite","e546df2e1ec9f53244a066c070ba5134af565f28",env,log)
                    checked([go,"build","-p","4","-trimpath","-o",str(BIN)+os.sep,
                             "./cmd/dendrite","./cmd/generate-config","./cmd/generate-keys"],src,{**env,"CGO_ENABLED":"0"},log)
                src=None
                if not target.exists():
                    src=Path(__file__).with_name(key) if info.get("local")==key else checkout(info["repo"],info["ref"],env,log)
            if key == "signal":
                from signal_runtime import prepare_signal
                prepare_signal()
            if src:
                if not binary_only: status(folder,"building","Preparing "+info["name"])
                temp=BIN/(key+".building"+EXT)
                with TemporaryDirectory() as overlay:
                    checked([go,"build",*build_flags(key,src,Path(overlay)),"-p","3","-tags","goolm","-trimpath","-ldflags=-s -w",
                             "-o",temp,"." if info.get("local")==key else "./cmd/"+info["cmd"]],src,{**env,"CGO_ENABLED":"1"},log)
                os.replace(temp,target)
            if binary_only: return
            try:
                import yaml
            except ImportError:
                checked([sys.executable,"-m","pip","install","--user","PyYAML==6.0.3"],folder,env,log)
            if prepare_only:
                status(folder,"prepared","Ready to connect")
                return
            (folder/"enabled").touch()
            subprocess.Popen([sys.executable,str(Path(__file__).with_name("runtime.py"))],cwd=ROOT,
                creationflags=HIDDEN,stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=log)
            status(folder,"ready","Waiting for the local connection")
        except Exception as e:
            if not binary_only: status(folder,"failed",str(e) if isinstance(e,ValueError) else "The connector could not be prepared. See its install.log on the messaging host.")
            raise


if __name__=="__main__":
    install(sys.argv[1], '--prepare-only' in sys.argv[2:], '--binary-only' in sys.argv[2:])
