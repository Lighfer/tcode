// 来源：ZCode 3.17.2；仅恢复所需模块，未执行应用入口。
import { a as s } from "./original-2-chunk-IYVG6UP7.mjs";
import { createConnection as E } from "node:net";
var u=class extends Error{static{s(this,"CuaHelperError")}code;constructor(r,c,l){super(c),this.name="CuaHelperError",this.code=r,l?.cause!==void 0&&(this.cause=l.cause)}};
var p=class extends Error{static{s(this,"BrokerAuthRejectedError")}};
function C(a){return new Promise(r=>setTimeout(r,a))}
function M(a){let{socketPath:r,method:c,params:l,timeoutMs:d}=a,i=s(o=>o.split(r).join("<socket>"),"sanitize");return new Promise((o,n)=>{let e=E(r),t="",w=!1,y=!1,m=s(f=>{y||(y=!0,e.destroy(),f())},"finish");e.on("close",()=>m(()=>n(new Error(i("broker connection closed before reply"))))),e.on("error",f=>m(()=>n(new Error(i(f.message))))),e.setTimeout(d),e.setEncoding("utf8"),e.on("connect",()=>{e.write(`${JSON.stringify({id:0,method:"authenticate",params:{}})}
`)}),e.on("data",f=>{t+=f;let h=t.indexOf(`
`);for(;h>=0;){let g=t.slice(0,h);if(t=t.slice(h+1),g.trim()){let k;try{k=JSON.parse(g)}catch{h=t.indexOf(`
`);continue}if(w){m(()=>o(k));return}else{if(w=!0,k.ok!==!0){m(()=>n(new p("broker auth rejected")));return}e.write(`${JSON.stringify({id:1,method:c,params:l})}
`)}}h=t.indexOf(`
`)}}),e.on("timeout",()=>m(()=>n(new Error(i("broker exchange timed out")))))})}
async function D(a,r={}){let c=r.timeoutMs??5e3,l=r.pollIntervalMs??100,d=r.perTryTimeoutMs??1e3,i=Date.now()+c,o;for(;;){let n=Math.max(1,Math.min(d,i-Date.now()));try{let e=await M({socketPath:a,method:"broker_info",params:{},timeoutMs:n});if(e.ok===!0){let t=e.result??{},w=typeof t.bundle_id=="string"?t.bundle_id:null,y=typeof t.pid=="number"?t.pid:null;return{bundleId:w,pid:y}}}catch(e){if(e instanceof p)throw new u("auth_failed","ZCode Computer Use rejected this process as a broker peer (code-signature gate). ZCode and the helper may be version-mismatched; reinstall or repair the helper component.");o=e}if(Date.now()>=i)break;await C(Math.min(l,Math.max(0,i-Date.now())))}throw new u("health_timeout",`ZCode Computer Use did not become ready within ${c}ms. It may have failed to launch or lacks required permissions (${o instanceof Error?o.message:String(o??"no connection")}).`)}
async function H(a){let{socketPath:r,method:c,params:l={},timeoutMs:d=2e3}=a,i=s(t=>t.split(r).join("<socket>"),"sanitize"),o;try{o=await M({socketPath:r,method:c,params:l,timeoutMs:d})}catch(t){throw t instanceof p?new u("auth_failed",i("broker auth rejected")):t}if(o.ok===!0)return o.result;let n=o.error,e=typeof n=="string"?n:n&&typeof n=="object"&&"message"in n?String(n.message):"broker error";throw new Error(i(e))}
export { H, D, M, p, u, C, H as callBrokerMethod, D as probeHelperHealth, u as a, M as b, D as c, H as d };
