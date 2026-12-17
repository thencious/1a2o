"""Run the private Matrix homeserver and installed network bridges on the app host."""
import hashlib
import hmac
import json
import os
from pathlib import Path
import secrets
import subprocess
import sys
import time
import urllib.error
import urllib.request

import yaml

ROOT = Path(__file__).resolve().parents[2]
DATA = ROOT / ".context" / "native-messages"
TOOLS = ROOT.parent / "tools" / "1a2o-bridges"
BIN = TOOLS / "bin"
NETWORKS = json.loads(Path(__file__).with_name("networks.json").read_text("utf8"))
SERVER = "messaging.localhost"
OWNER = "@owner:" + SERVER
MATRIX = "http://127.0.0.1:29400"
HIDDEN = getattr(subprocess, "CREATE_NO_WINDOW", 0)


def atomic(path, value):
    temp = path.with_name(path.name + "." + secrets.token_hex(6))
    with temp.open("x", encoding="utf8") as dst:
        dst.write(json.dumps(value, ensure_ascii=False))
    os.replace(temp, path)


def read(path):
    return json.loads(path.read_text("utf8"))


def exe(name):
    preferred = NETWORKS.get(name, {}).get("binary")
    if preferred and (BIN / (preferred + (".exe" if os.name == "nt" else ""))).is_file():
        name = preferred
    return str(BIN / (name + (".exe" if os.name == "nt" else "")))


def run(args, cwd=DATA):
    return subprocess.check_output(args, cwd=cwd, stderr=subprocess.STDOUT, creationflags=HIDDEN, timeout=120)


def fetch(url, data=None, token=None):
    req = urllib.request.Request(url, data=json.dumps(data).encode() if data is not None else None)
    if token:
        req.add_header("Authorization", "Bearer " + token)
    req.add_header("Content-Type", "application/json")
    with urllib.request.urlopen(req, timeout=12) as response:
        return json.load(response)


def launch(args, cwd, name):
    env = None
    if name == "signal":
        from signal_runtime import environment
        env = environment()
    with (DATA / (name + ".log")).open("ab") as log:
        return subprocess.Popen(args, cwd=cwd, env=env, stdin=subprocess.DEVNULL, stdout=log,
                                stderr=log, creationflags=HIDDEN)


def registration(key, data):
    port = NETWORKS[key]["port"]
    return {"id": key, "url": f"http://127.0.0.1:{port}", "as_token": data["as"],
            "hs_token": data["hs"], "sender_localpart": key + "as",
            "namespaces": {"users": [{"regex": f"^@{key}(_.*|bot):messaging\\.localhost$", "exclusive": True}],
                           "aliases": [], "rooms": []},
            "de.sorunome.msc2409.push_ephemeral": True, "receive_ephemeral": True,
            "rate_limited": False}


def bootstrap():
    DATA.mkdir(mode=0o700, parents=True, exist_ok=True)
    if (DATA / "host.json").exists():
        private = read(DATA / "host.json")
    else:
        private = {"registration": secrets.token_hex(32), "password": secrets.token_urlsafe(48),
                   "bridges": {}}
    for key, info in NETWORKS.items():
        if "port" not in info:
            continue
        creds = private["bridges"].setdefault(key, {k: secrets.token_hex(32) for k in ("as", "hs", "provision")})
        atomic(DATA / (key + "-registration.yaml"), registration(key, creds))
    atomic(DATA / "host.json", private)
    if not (DATA / "matrix_key.pem").exists():
        run([exe("generate-keys"), "--private-key", "matrix_key.pem"])
    cfg = yaml.safe_load(run([exe("generate-config"), "-server", SERVER, "-dir", "."]))
    cfg["global"].update(disable_federation=True, trusted_third_party_id_servers=[])
    cfg["client_api"].update(registration_disabled=True, registration_shared_secret=private["registration"])
    cfg["app_service_api"]["config_files"] = [k + "-registration.yaml" for k, info in NETWORKS.items() if info.get("port")]
    cfg["federation_api"]["key_perspectives"] = []
    cfg["logging"] = [{"type":"file", "level":"warn", "params":{"path":"log"}}]
    atomic(DATA / "homeserver.yaml", cfg)
    return private


def matrix_account(private):
    try:
        return fetch(MATRIX + "/_matrix/client/v3/login", {"type":"m.login.password",
            "identifier":{"type":"m.id.user","user":"owner"}, "password": private["password"],
            "device_id":"1A2O", "initial_device_display_name":"1a2o"})["access_token"]
    except urllib.error.HTTPError as e:
        if e.code != 403:
            raise
    nonce = fetch(MATRIX + "/_synapse/admin/v1/register")["nonce"]
    msg = "\x00".join([nonce, "owner", private["password"], "notadmin"]).encode()
    mac = hmac.new(private["registration"].encode(), msg, hashlib.sha1).hexdigest()
    answer = fetch(MATRIX + "/_synapse/admin/v1/register",
                   {"nonce":nonce,"username":"owner","password":private["password"],"admin":False,"mac":mac})
    return answer["access_token"] if "access_token" in answer else matrix_account(private)


def remove_whatsapp_name_suffix(key, config):
    if key != "whatsapp":
        return False
    network = config.get("network", {})
    template = network.get("displayname_template")
    if not isinstance(template, str) or not template.endswith(" (WA)"):
        return False
    network["displayname_template"] = template.removesuffix(" (WA)")
    return True


def apply_whatsapp_system_proxy(key, folder, cfg):
    if key != "whatsapp" or os.name != "nt":
        return False
    network = cfg["network"]
    marker = folder / "system-proxy.json"
    previous = read(marker) if marker.exists() else None
    if network.get("get_proxy_url") or network.get("proxy") not in (None, "", previous):
        return False
    # Match the desktop launcher's policy for a locally configured Windows proxy.
    from urllib.parse import urlsplit
    proxies = urllib.request.getproxies()
    proxy = proxies.get("https") or proxies.get("http")
    if proxy:
        url = urlsplit(proxy)
        if url.hostname not in ("127.0.0.1", "localhost", "::1") or url.scheme not in ("http", "https", "socks5") or url.username or url.password:
            proxy = None
    if network.get("proxy") == proxy:
        return False
    atomic(marker, proxy)
    network["proxy"] = proxy
    return True


def bridge_config(key, private):
    folder = DATA / key
    folder.mkdir(mode=0o700, exist_ok=True)
    config = folder / "config.yaml"
    if key == "telegram" and not (DATA / "telegram-app.json").is_file():
        raise ValueError("Add your Telegram app ID and hash in 1a2o.")
    logging = {"min_level":"warn","writers":[{"type":"file","format":"json","filename":"./logs/bridge.log","max_size":4,"max_backups":2}]}
    if config.exists():
        cfg = yaml.safe_load(config.read_text("utf8"))
        changed = cfg.get("logging") != logging
        cfg["logging"] = logging
        if apply_whatsapp_system_proxy(key, folder, cfg):
            changed = True
        if remove_whatsapp_name_suffix(key, cfg):
            changed = True
        if key == "telegram":
            app = read(DATA / "telegram-app.json")
            changed = changed or any(cfg["network"].get(k) != v for k, v in app.items())
            cfg["network"].update(app)
        if changed: atomic(config, cfg)
        return
    example = folder / "example.yaml"
    if not example.is_file():
        run([exe(key), "-e", "-c", str(example)], folder)
    cfg = yaml.safe_load(example.read_text("utf8"))
    remove_whatsapp_name_suffix(key, cfg)
    apply_whatsapp_system_proxy(key, folder, cfg)
    port = NETWORKS[key]["port"]
    cred = private["bridges"][key]
    cfg["logging"] = logging
    cfg["homeserver"].update(address=MATRIX, domain=SERVER, software="standard")
    cfg["appservice"].update(address=f"http://127.0.0.1:{port}", hostname="127.0.0.1", port=port,
        id=key, as_token=cred["as"], hs_token=cred["hs"], username_template=key+"_{{.}}")
    cfg["appservice"]["bot"].update(username=key+"bot", avatar="remove")
    cfg["database"].update(type="sqlite3-fk-wal", uri="file:bridge.db?_txlock=immediate")
    cfg["provisioning"]["shared_secret"]=cred["provision"]
    cfg["bridge"].update(permissions={OWNER:"admin"}, split_portals=True)
    cfg["matrix"].update(message_status_events=True, federate_rooms=False)
    cfg["backfill"]["enabled"]=True
    cfg["encryption"].update(allow=False, default=False)
    if key=="telegram":
        cfg["network"].update(read(DATA / "telegram-app.json"))
    if key=="line":
        cfg["network"]={**(cfg.get("network") or {}),"qr_login":True}
    atomic(config,cfg)


def supervise():
    import socket
    lock = socket.socket()
    if os.name == "nt":
        lock.setsockopt(socket.SOL_SOCKET,socket.SO_EXCLUSIVEADDRUSE,1)
    try:
        lock.bind(("127.0.0.1",29401))
    except OSError:
        return
    from install import protect_data
    protect_data()
    manifest = Path(__file__).with_name("networks.json")
    initial = manifest.read_bytes()
    private = bootstrap()
    server = launch([exe("dendrite"), "-config","homeserver.yaml","-http-bind-address","127.0.0.1:29400"],DATA,"matrix")
    workers = {}
    binaries = {}
    upgrades = {}
    retry_after = {}
    try:
        for _ in range(120):
            if server.poll() is not None:
                raise RuntimeError("Local messaging database stopped. See matrix.log.")
            try:
                fetch(MATRIX+"/_matrix/client/versions")
                break
            except OSError:
                time.sleep(.5)
        token = matrix_account(private)
        atomic(DATA/"session.json", {"token":token,"owner":OWNER})
        while server.poll() is None:
            if manifest.read_bytes() != initial:
                break
            for key, info in NETWORKS.items():
                if not info.get("port"): continue
                if not (DATA/key/"enabled").exists() or not Path(exe(key)).is_file():
                    continue
                proc=workers.get(key)
                binary = exe(key)
                if info.get("binary") and Path(binary).stem != info["binary"] and key not in upgrades:
                    upgrades[key] = launch([sys.executable,str(Path(__file__).with_name("install.py")),key,"--binary-only"],DATA,key+"-upgrade")
                if proc is not None and proc.poll() is None:
                    if binaries[key] == binary: continue
                    proc.terminate()
                    proc.wait(timeout=10)
                    retry_after.pop(key, None)
                if time.monotonic() < retry_after.get(key,0):
                    continue
                retry_after[key]=time.monotonic()+30
                try:
                    bridge_config(key,private)
                except Exception:
                    atomic(DATA/key/"health.json", {"failed":True,"detail":"The connector configuration could not be loaded. Reopen account setup to retry."})
                    continue
                atomic(DATA/key/"health.json", {"failed": proc is not None, "detail":"The connector stopped. Retry setup or check its local log."})
                # Dendrite advertises Matrix 1.2. This is the upstream bridge's
                # compatibility mode. Media uses Dendrite's v3 endpoint below.
                binaries[key]=binary
                workers[key]=launch([binary, "-c","config.yaml","--ignore-unsupported-server"],
                                     DATA/key,key)
            time.sleep(1)
        if server.poll() is not None:
            raise RuntimeError("Local messaging database exited")
    finally:
        for proc in [*workers.values(),server]:
            if proc.poll() is None:
                proc.terminate()
        for proc in [*workers.values(),server]:
            try: proc.wait(timeout=5)
            except subprocess.TimeoutExpired: proc.kill()
        lock.close()
    if manifest.read_bytes() != initial:
        os.execv(sys.executable, [sys.executable, str(Path(__file__).resolve())])


if __name__ == "__main__":
    os.umask(0o077)
    supervise()
