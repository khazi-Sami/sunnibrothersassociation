/* eslint-disable @typescript-eslint/no-require-imports */
const { Client } = require('pg');
const { PrismaClient } = require('@prisma/client');
const { PrismaPg } = require('@prisma/adapter-pg');
const { performance } = require('node:perf_hooks');
async function main() {
  const url = new URL(process.env.DATABASE_URL || '');
  if (url.hostname !== 'ep-restless-mouse-biyjl3zv.c-5.ap-southeast-1.aws.neon.tech' || url.pathname !== '/neondb' || process.env.PREVIEW_NEON_PROJECT_ID !== 'nameless-bird-93133149') throw Error('Verified preview required');
  const times = [];
  for (let i=0;i<5;i++) {
    const c = new Client({connectionString: url.toString()});
    const start = performance.now();
    await c.connect();
    const connected = performance.now();
    await c.query('SELECT 1');
    const queried = performance.now();
    await c.end();
    times.push({connectMs:Math.round(connected-start),queryMs:Math.round(queried-connected)});
  }
  let queries=0;
  const prisma = new PrismaClient({adapter:new PrismaPg({connectionString:url.toString()}),log:[{emit:'event',level:'query'}]});
  prisma.$on('query',()=>queries++);
  try {
    const samples=[];
    for(let i=0;i<5;i++) {
      const before=queries, t=performance.now();
      await prisma.class.findMany({where:{status:{in:['SCHEDULED','LIVE']},scheduledAt:{lt:new Date()}},include:{course:{select:{enrollments:{select:{studentId:true}}}}}});
      samples.push({ms:Math.round(performance.now()-t),sqlQueries:queries-before});
    }
    console.log(JSON.stringify({connection:times,baselineConflictQuery:samples}));
  } finally { await prisma.$disconnect(); }
}
main().catch(e=>{console.error(e.message.replace(/postgres(?:ql)?:\/\/\S+/g,'[redacted]'));process.exitCode=1});
