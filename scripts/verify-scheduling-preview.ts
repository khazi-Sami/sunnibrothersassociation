import { PrismaClient, Prisma } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { saveSession, ScheduleError } from "../lib/education/tuition";

async function main() {
  const url = new URL(process.env.DATABASE_URL || "");
  assert.equal(process.env.PREVIEW_NEON_PROJECT_ID, "nameless-bird-93133149");
  assert.equal(url.hostname, "ep-restless-mouse-biyjl3zv.c-5.ap-southeast-1.aws.neon.tech");
  assert.equal(url.pathname, "/neondb");
  const fixture = JSON.parse(readFileSync(process.env.PERF_FIXTURE_FILE || "/tmp/sba-perf-fixture.json", "utf8"));
  assert.match(fixture.run, /^[0-9a-f-]{36}$/);
  const course = await (async () => {
    let count = 0;
    const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: url.toString() }), log: [{ emit: "event", level: "query" }] });
    db.$on("query", () => count++);
    (globalThis as unknown as { prisma: PrismaClient }).prisma = db;
    try {
      const c = await db.course.findUniqueOrThrow({ where: { id: fixture.courseIds[0] } });
      const data: Prisma.ClassUncheckedCreateInput = {
        courseId: c.id, teacherId: c.teacherId, title: "Performance SQL verification",
        scheduledAt: new Date(Date.now() + 20 * 86400000), durationMinutes: 45,
        classType: "GOOGLE_MEET", googleMeetUrl: "https://meet.google.com/abc-defg-hij",
        sessionType: "COURSE", assignedStudentIds: [],
      };
      const actor = { id: c.teacherId, role: "TEACHER" };
      const start = count;
      const key = randomUUID();
      const saved = await saveSession(data, actor, undefined, key);
      console.log(JSON.stringify({operation:"createAndStart",sqlQueries:count-start}));
      assert.equal(saved.status,"LIVE");
      const pair = await Promise.all([saveSession(data, actor, undefined, key),saveSession(data, actor, undefined, key)]);
      assert.equal(pair[0].id,saved.id); assert.equal(pair[1].id,saved.id);
      await db.class.update({where:{id:saved.id},data:{status:"ENDED"}});
      const concurrent = await Promise.allSettled([saveSession(data,actor),saveSession(data,actor)]);
      assert.equal(concurrent.filter(r=>r.status==="fulfilled").length,1);
      assert.ok(concurrent.some(r=>r.status==="rejected" && r.reason instanceof ScheduleError));
      console.log(JSON.stringify({operation:"schedulingConcurrency",deduplication:"PASS",conflict:"PASS"}));
      return c.id;
    } finally { await db.$disconnect(); }
  })();
  console.log(JSON.stringify({verifiedCourse:!!course}));
}
main().catch(error => { console.error(error.name, String(error.message).split("\n")[0]); process.exitCode=1; });
