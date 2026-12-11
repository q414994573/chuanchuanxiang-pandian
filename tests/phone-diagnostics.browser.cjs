// The phone and notification service are local fixtures on reserved .invalid origins.
'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const pw=require(process.env.CCX_PLAYWRIGHT_MODULE||'playwright');
const engine=process.env.CCX_BROWSER_ENGINE||'chromium', cases=[],errors=[];
(async()=>{
  const browser=await pw[engine].launch();
  try{
    const page=await browser.newPage({viewport:{width:360,height:780},isMobile:true});
    page.on('pageerror',e=>errors.push(e.message));
    const base='https://phone.invalid',requests=[];
    await page.route('**/*',async route=>{
      const u=new URL(route.request().url());assert.equal(u.origin,base);
      if(u.pathname==='/')return route.fulfill({contentType:'text/html; charset=utf-8',body:'<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><ccx-phone-settings></ccx-phone-settings><script src="/phone.js"></script>'});
      if(u.pathname==='/phone.js')return route.fulfill({contentType:'text/javascript; charset=utf-8',body:fs.readFileSync(require.resolve('../ordering/phone-push.js'),'utf8')});
      if(u.pathname==='/order-notice/version')return route.fulfill({json:{version:'order8'}});
      const body=route.request().postDataJSON();requests.push([u.pathname,body]);
      if(u.pathname==='/key')return route.fulfill({json:{key:'YQ'}});
      if(u.pathname==='/subscribe')return route.fulfill({status:503});
      if(u.pathname.startsWith('/phone-test/'))return route.fulfill({json:{id:body.id,selection:'selected',upstream:201,received:u.pathname.endsWith('status')?1:null,display:null,seen:null}});
      throw Error('Unexpected route '+u.pathname);
    });
    await page.addInitScript(()=>{
      const owner='fixture';localStorage.setItem('ccx-phone-push-owner',owner);
      const sub={endpoint:'https://fcm.googleapis.com/fcm/send/synthetic',keys:{},options:{applicationServerKey:Uint8Array.of(97).buffer}};
      let lastTag;
      const reg={scope:'https://phone.invalid/',active:{scriptURL:'https://phone.invalid/phone-service.js'},
        pushManager:{getSubscription:async()=>sub,subscribe:async()=>sub},
        showNotification:async(_title,opt)=>{lastTag=opt.tag;},getNotifications:async()=>[{tag:lastTag}]};
      Object.defineProperty(navigator,'serviceWorker',{value:{register:async()=>reg,ready:Promise.resolve(reg)}});
      Object.defineProperty(window,'Notification',{value:{permission:'granted'}});
      window.startFixture=()=>window.ccxPhone.session('https://phone.invalid',{uid:owner,getIdToken:async()=>owner});
    });
    await page.goto(base);await page.evaluate(()=>window.startFixture());
    await page.getByRole('button',{name:'重新登记本机通知'}).waitFor();
    await page.getByText('诊断详情').click();
    await page.getByText(/本机测试版本 phone5 · 订单通知服务 order8/).waitFor();
    cases.push('phone test and live order service versions are labelled independently');
    await page.getByRole('button',{name:'测试本机通知显示'}).click();
    assert.match(await page.locator('ccx-phone-settings').innerText(),/服务器登记：未确认。HTTP 503/);
    cases.push('local test preserves remote registration failure');
    await page.getByRole('button',{name:'只给这台手机发测试'}).click();
    await page.getByText(/暂未收到手机回执/).waitFor();
    await page.getByText(/手机脚本已回执/).waitFor();
    const start=requests.filter(([p])=>p==='/phone-test/start');assert.equal(start.length,1);
    assert.equal(start[0][1].key,'YQ');assert.equal(start[0][1].id,requests.find(([p])=>p==='/phone-test/status')[1].id);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    cases.push('one tap polls same test ID; stages remain readable on a narrow phone');
    await page.reload();await page.evaluate(()=>window.startFixture());
    await page.getByText(/手机脚本已回执/).waitFor();
    assert.equal(requests.filter(([p])=>p==='/phone-test/start').length,1);
    cases.push('reopen resumes previous receipt without another push');assert.deepEqual(errors,[]);
    const dest=process.env.CCX_BROWSER_OUTPUT;if(dest){fs.mkdirSync(dest,{recursive:true});fs.writeFileSync(path.join(dest,'phone-diagnostics-report.json'),JSON.stringify({passed:cases.length,failed:0,pageErrors:errors,cases,browserVersion:browser.version()}));}
    console.log(cases);
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
