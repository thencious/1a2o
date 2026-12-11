"""Run the native Messages transport against a disposable loopback homeserver."""
import hashlib
import hmac
import json
import os
from pathlib import Path
import secrets
import socket
import subprocess
import tempfile
import time
import urllib.request

import runtime

def main():
    with tempfile.TemporaryDirectory(prefix="1a2o-messaging-smoke-") as folder:
        data = Path(folder)
        with socket.socket() as port:
            port.bind(("127.0.0.1", 0))
            origin = "http://127.0.0.1:" + str(port.getsockname()[1])
        registration = secrets.token_hex(32)
        runtime.run([runtime.exe("generate-keys"), "--private-key", "matrix_key.pem"], data)
        config = runtime.yaml.safe_load(runtime.run([runtime.exe("generate-config"), "-server", runtime.SERVER, "-dir", "."], data))
        config["global"].update(disable_federation=True, trusted_third_party_id_servers=[])
        config["client_api"].update(registration_disabled=True, registration_shared_secret=registration)
        config["federation_api"]["key_perspectives"] = []
        config["logging"] = [{"type":"file","level":"warn","params":{"path":"log"}}]
        runtime.atomic(data/"test.yaml",config)
        def request(path,method="GET",payload=None,token=None):
            headers={"Content-Type":"application/json"}
            if token: headers["Authorization"]="Bearer "+token
            req=urllib.request.Request(origin+path,data=None if payload is None else json.dumps(payload).encode(),headers=headers,method=method)
            with urllib.request.urlopen(req,timeout=10) as r: return json.load(r)
        def user(localpart):
            password=secrets.token_urlsafe(24)
            nonce=request("/_synapse/admin/v1/register")["nonce"]
            mac=hmac.new(registration.encode(),"\0".join([nonce,localpart,password,"notadmin"]).encode(),hashlib.sha1).hexdigest()
            request("/_synapse/admin/v1/register","POST",dict(nonce=nonce,username=localpart,password=password,admin=False,mac=mac))
            return request("/_matrix/client/v3/login","POST",{"type":"m.login.password","identifier":{"type":"m.id.user","user":localpart},"password":password})["access_token"]
        server=subprocess.Popen([runtime.exe("dendrite"),"-config","test.yaml","-http-bind-address",origin.split("//")[1]],cwd=data,
                                stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,creationflags=runtime.HIDDEN)
        try:
            for i in range(100):
                try: request("/_matrix/client/versions");break
                except OSError:
                    if server.poll() is not None: raise RuntimeError("Test homeserver stopped")
                    time.sleep(.15)
            owner,bot=user("owner"),user("fixturebot")
            name="@fixturebot:"+runtime.SERVER
            state=[{"type":"m.bridge","state_key":"fixture://conversation","content":{"bridgebot":name,"creator":name,"channel":{"id":"chat","fi.mau.receiver":"qa-owner"},"com.beeper.room_type.v2":"dm"}},
                   {"type":"com.beeper.room_features","state_key":"fixture","content":{"edit":2,"reply":2,"reaction":2,"read_receipts":True}}]
            room=request("/_matrix/client/v3/createRoom","POST",{"name":"Fixture","preset":"private_chat","invite":[runtime.OWNER],"initial_state":state},bot)["room_id"]
            env={**os.environ,"ONE_A_TWO_O_TEST_SERVER":origin,"ONE_A_TWO_O_TEST_OWNER":owner,"ONE_A_TWO_O_TEST_ROOM":room}
            node=runtime.ROOT.parent/"tools"/"node-v24.22.1-win-x64"/"node.exe"
            if not node.is_file(): node="node"
            subprocess.run([str(node),"node_modules/vitest/vitest.mjs","run","utils/native-messages/transport.test.ts","--reporter=dot"],cwd=runtime.ROOT/"apps/web",env=env,check=True)
        finally:
            server.terminate()
            server.wait(timeout=15)

if __name__=="__main__":main()
