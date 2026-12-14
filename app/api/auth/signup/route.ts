import { NextResponse } from "next/server";
import bcrypt from "bcrypt";
import { createHash } from "node:crypto";
import { Prisma } from "@prisma/client";
import { getPrisma } from "@/lib/prisma";

export async function POST(req: Request) {
  try {
    const prisma = getPrisma();
    // Vercel supplies this header; never trust client-supplied forwarding headers on other hosts.
    const ip = process.env.VERCEL ? req.headers.get("x-real-ip") : null;
    if (process.env.NODE_ENV === "production" && (!process.env.VERCEL || !ip)) {
      return NextResponse.json({ error: "Signup is temporarily unavailable" }, { status: 503 });
    }
    const key = createHash("sha256").update(ip || "local").digest("hex");
    const [limit] = await prisma.$queryRaw<{ attempts: number }[]>`
      INSERT INTO "SignupRateLimit" ("key", "attempts", "expiresAt")
      VALUES (${key}, 1, NOW() + INTERVAL '15 minutes')
      ON CONFLICT ("key") DO UPDATE SET
        "attempts" = CASE WHEN "SignupRateLimit"."expiresAt" <= NOW() THEN 1 ELSE "SignupRateLimit"."attempts" + 1 END,
        "expiresAt" = CASE WHEN "SignupRateLimit"."expiresAt" <= NOW() THEN NOW() + INTERVAL '15 minutes' ELSE "SignupRateLimit"."expiresAt" END
      RETURNING "attempts"`;
    if (limit.attempts > 10) return NextResponse.json({ error: "Too many signup attempts. Please try again later." }, { status: 429 });
    const body = await req.json().catch(() => null);
    if (!body) {
      return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
    }

    const name = (body.name ?? "").toString().trim();
    const email = (body.email ?? "").toString().trim().toLowerCase();
    const password = (body.password ?? "").toString();

    if (!name || name.length > 100 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 || !password || Buffer.byteLength(password, "utf8") > 72) {
      return NextResponse.json(
        { error: "Enter a valid name, email and password" },
        { status: 400 }
      );
    }

    if (password.length < 6) {
      return NextResponse.json(
        { error: "Password must be at least 6 characters" },
        { status: 400 }
      );
    }

    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) {
      return NextResponse.json({ error: "Email already used" }, { status: 409 });
    }

    const hash = await bcrypt.hash(password, 10);

    await prisma.$transaction(async (tx) => {
      const student = await tx.user.create({ data: { name, email, password: hash, role: "STUDENT", isActive: false, studentStatus: "PENDING_APPROVAL" } });
      await tx.studentStatusHistory.create({ data: { studentId: student.id, actorId: student.id, toStatus: "PENDING_APPROVAL" } });
      await tx.studentNotification.create({ data: { studentId: student.id, type: "REGISTRATION", title: "Registration received", message: "Your account is awaiting administrator approval." } });
      await tx.adminNotification.create({ data: { type: "STUDENT_REGISTRATION", actorUserId: student.id, title: "Student approval requested", message: `${name} registered and is awaiting approval.`, entityType: "user", entityId: student.id } });
    });

    return NextResponse.json({ ok: true }, { status: 201 });
  } catch (err) {
    console.error("SIGNUP_ERROR:", err);
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") return NextResponse.json({ error: "Email already used" }, { status: 409 });
    return NextResponse.json({ error: "Unable to create account. Please try again." }, { status: 500 });
  }
}
