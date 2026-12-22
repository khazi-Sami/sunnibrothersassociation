import { chromium, request } from 'playwright';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
const base=process.env.PREVIEW_URL;
const share=readFileSync(process.env.PREVIEW_SHARE_URL_FILE,'utf8').trim();
assert.equal(new URL(base).hostname,new URL(share).hostname);
const accounts=JSON.parse(readFileSync(process.env.PREVIEW_ACCESS_FILE,'utf8')).credentials;
const teacher=accounts.find(a=>a.email==='teacher1@example.test');
const browser=await chromium.launch();
const api=await request.newContext({baseURL:base,timeout:30000});
try {
  await api.get(share);
  const csrf=await (await api.get('/api/auth/csrf')).json();
  await api.post('/api/auth/callback/credentials',{form:{csrfToken:csrf.csrfToken,email:teacher.email,password:teacher.password,json:'true'},maxRedirects:0});
  const session=await (await api.get('/api/auth/session')).json();
  assert.equal(session.user.email,teacher.email);
  const context=await browser.newContext({storageState:await api.storageState()});
  const page=await context.newPage();
  async function measure(fn){const t=performance.now();await fn();return Math.round(performance.now()-t)}
  const dashboard=await measure(async()=>{await page.goto(base+'/dashboard');await page.getByRole('link',{name:'Go to classes'}).waitFor()});
  await page.waitForLoadState('networkidle');
  const navigationSamples=[];
  for(let i=0;i<3;i++){
    await page.evaluate(()=>{
      window.navMs=null;
      document.addEventListener('click',()=>{
        const t=performance.now();
        const observer=new MutationObserver(()=>{
          if([...document.querySelectorAll('h3')].some(b=>b.textContent?.includes('Algebra Basics'))){
            observer.disconnect();requestAnimationFrame(()=>{window.navMs=Math.round(performance.now()-t)});
          }
        });
        observer.observe(document.body,{subtree:true,childList:true});
      },{once:true,capture:true});
    });
    await page.getByRole('link',{name:'Go to classes'}).click();
    await page.waitForFunction(()=>window.navMs!==null);
    navigationSamples.push(await page.evaluate(()=>window.navMs));
    await page.goBack();
    await page.getByRole('link',{name:'Go to classes'}).waitFor();
    await page.waitForLoadState('networkidle');
  }
  await page.getByRole('link',{name:'Go to classes'}).click();
  await page.evaluate(()=>{window.__feedbackMs=null;document.addEventListener('click',()=>{const t=performance.now();requestAnimationFrame(()=>{window.__feedbackMs=performance.now()-t})},{once:true,capture:true})});
  await page.getByRole('button',{name:'Start Live Class',exact:true}).click();
  await page.getByRole('dialog').waitFor();
  const feedback=await page.evaluate(()=>window.__feedbackMs);
  console.log(JSON.stringify({operation:'chromiumNavigation',dashboardReadyMs:dashboard,clickToCoursePaintMs:navigationSamples,buttonFrameMs:Math.round(feedback)}));
  for(const width of [390,768,1440]){
    await page.setViewportSize({width,height:900});
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>document.documentElement.clientWidth),false);
  }
  console.log(JSON.stringify({operation:'responsiveDialog',widths:[390,768,1440],result:'PASS'}));
  await context.close();
  const loginContext=await browser.newContext();
  const loginPage=await loginContext.newPage();
  await loginPage.goto(share);await loginPage.goto(base+'/login');await loginPage.waitForLoadState('networkidle');
  await loginPage.locator('#login-email').fill(teacher.email);await loginPage.locator('#login-password').fill(teacher.password);
  await loginPage.getByRole('button',{name:'Continue'}).click();
  try {await loginPage.waitForURL(/dashboard|admin/,{timeout:15000});console.log(JSON.stringify({operation:'browserLogin',result:'PASS'}));}
  catch {console.log(JSON.stringify({operation:'browserLogin',result:'FAIL',alert:await loginPage.getByRole('alert').allTextContents()}));process.exitCode=1;}
  await loginContext.close();
} catch(error){console.error('Browser measurement failed:',error.name,String(error.message).split('\n')[0]);process.exitCode=1}
finally {await api.dispose();await browser.close()}
