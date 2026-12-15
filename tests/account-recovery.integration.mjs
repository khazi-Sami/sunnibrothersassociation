import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import bcrypt from 'bcrypt';
import { chromium } from 'playwright';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
const db = new URL(process.env.DATABASE_URL || ''); assert.equal(db.hostname,'127.0.0.1'); assert.equal(db.pathname,'/sunnibrothers_demo');
const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });
const base='http://localhost:3001', email=`recovery-${Date.now()}@example.test`, password='local-recovery-password-123';
const user=await prisma.user.create({data:{email,name:'Recovery fixture',password:await bcrypt.hash(password,10),role:'STUDENT'}});
function hash(t){return createHash('sha256').update(t).digest('hex')}
async function token(type,expiresAt,emailValue=email){const raw=randomBytes(32).toString('base64url');await prisma.accountToken.create({data:{userId:user.id,tokenHash:hash(raw),email:emailValue,type,expiresAt}});return raw}
async function consume(body){return fetch(base+'/api/account/consume',{method:'POST',headers:{'content-type':'application/json','x-real-ip':'127.0.0.1'},body:JSON.stringify(body)})}
try {
  const notConfigured=await fetch(base+'/api/account/request',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({email,type:'PASSWORD_RESET'})});assert.equal(notConfigured.status,503);
  const csrf=await fetch(base+'/api/auth/csrf');let cookie=csrf.headers.getSetCookie().map(x=>x.split(';')[0]).join('; ');const c=(await csrf.json()).csrfToken;
  const login=await fetch(base+'/api/auth/callback/credentials',{method:'POST',redirect:'manual',headers:{cookie,'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({csrfToken:c,email,password,json:'true'})});cookie+='; '+login.headers.getSetCookie().map(x=>x.split(';')[0]).join('; ');
  assert.equal((await fetch(base+'/api/education/classes',{headers:{cookie}})).status,200);
  const raw=await token('PASSWORD_RESET',new Date(Date.now()+60000));const body={token:raw,type:'PASSWORD_RESET',password:'new-local-password-123'};
  const results=await Promise.all([consume(body),consume(body)]);assert.deepEqual(results.map(r=>r.status).sort(),[200,400]);
  assert.equal((await fetch(base+'/api/education/classes',{headers:{cookie}})).status,401);
  const expired=await token('EMAIL_VERIFICATION',new Date(Date.now()-1000));assert.equal((await consume({token:expired,type:'EMAIL_VERIFICATION'})).status,400);
  const wrongEmail=await token('EMAIL_VERIFICATION',new Date(Date.now()+60000),'other@example.test');assert.equal((await consume({token:wrongEmail,type:'EMAIL_VERIFICATION'})).status,400);
  const verify=await token('EMAIL_VERIFICATION',new Date(Date.now()+60000));assert.equal((await consume({token:verify,type:'EMAIL_VERIFICATION'})).status,200);assert.equal((await consume({token:verify,type:'EMAIL_VERIFICATION'})).status,400);assert.ok((await prisma.user.findUniqueOrThrow({where:{id:user.id}})).emailVerifiedAt);
  const uiToken=await token('EMAIL_VERIFICATION',new Date(Date.now()+60000));const browser=await chromium.launch();try{const context=await browser.newContext({extraHTTPHeaders:{'x-real-ip':'127.0.0.1'}});const page=await context.newPage();await page.goto(base+'/account-action#type=EMAIL_VERIFICATION&token='+uiToken);await page.getByRole('button',{name:'Continue'}).click();await page.getByText('Completed. You can sign in now.').waitFor();assert.ok(!page.url().includes('token='));}finally{await browser.close();}
  console.log('Token expiry, single use, concurrent reset, email binding, session invalidation and missing delivery configuration: PASS');
} finally { await prisma.accountToken.deleteMany({where:{userId:user.id}}); await prisma.user.delete({where:{id:user.id}}); await prisma.$disconnect(); }
