// Entry point for a dedicated build of the upstream mautrix-manager login component.
import {useEffect,useState} from "react";
import {MatrixClient} from "../api/matrixclient";
import {ProvisioningClient} from "../api/provisionclient";
import type {LoginClient} from "../api/loginclient";
import BridgeLoginView from "./BridgeLoginView";
export interface Credentials {user_id:string;access_token:string}
declare global {
  interface Window {
    accountLink: {setup:()=>Promise<{name:string;url:string;flow:string;token:string}>};
  }
}
export default function App(){
  const [client,setClient]=useState<LoginClient|null>(null);
  const [name,setName]=useState("Account");
  const [error,setError]=useState("");
  useEffect(()=>{
    let active=true;
    async function start(){
      const data=await window.accountLink.setup();
      if(!active)return;
      setName(data.name);
      document.title="1a2o · "+data.name;
      const matrix=new MatrixClient("http://127.0.0.1:29400","@owner:messaging.localhost",data.token);
      await window.mautrixAPI.accessTokenChanged({homeserverURL:matrix.baseURL,accessToken:data.token});
      const bridge=new ProvisioningClient(data.url,matrix,false);
      const login=await bridge.startLogin(data.flow,()=>{});
      if(active)setClient(login);else login.cancel();
    }
    start().catch(e=>{if(active)setError(e.message)});
    return()=>{active=false};
  },[]);
  return <main style={{maxWidth:560,margin:"40px auto",padding:20}}>
    <h2>{name} sign-in</h2>
    {error?<p role="alert">{error}</p>:client?<BridgeLoginView client={client} onLoginComplete={()=>window.close()} onLoginCancel={()=>window.close()}/>:<p>Opening sign-in…</p>}
  </main>;
}
