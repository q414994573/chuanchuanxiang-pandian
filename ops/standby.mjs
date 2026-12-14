// Dedicated same-origin adapter for the shop's existing authenticated order API.
// No token storage, redirects, subscription management or user-selected destinations.
const host='https://ccx-standby-414994573.pages.dev';
const service='https://ccx-order-notices.q414994573.workers.dev';
const routes=new Set(['/validate-count','/finalized','/order-history']);
const deny=code=>new Response(null,{status:code,headers:{'Cache-Control':'no-store'}});
export async function handle(req,env,send=fetch){
 const url=new URL(req.url);
 if(!url.pathname.startsWith('/bridge/'))return env.ASSETS.fetch(req);
 const path=url.pathname.slice(7);
 if(url.origin!==host||url.search)return deny(403);
 const health=path==='/health'&&req.method==='GET';
 const headers=new Headers({'Origin':'https://q414994573.github.io'});
 if(!health){
  if(!routes.has(path)||req.method!=='POST')return deny(404);
  if(req.headers.get('Origin')!==host)return deny(403);
  const auth=req.headers.get('Authorization');
  if(!auth?.startsWith('Bearer '))return deny(401);
  if(Number(req.headers.get('content-length'))>2500000)return deny(413);
  headers.set('Authorization',auth);headers.set('Content-Type','application/json');
 }
 try{
  const r=await send(service+(health?'/order-notice/version':path),{
   method:req.method,headers,body:health?undefined:req.body,redirect:'manual',signal:AbortSignal.timeout(9000)
  });
  if(!r.ok)return deny(r.status>=400?r.status:502);
  return new Response(r.body,{status:r.status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
 }catch{return deny(503);}
}
export default {fetch:(req,env)=>handle(req,env)};
