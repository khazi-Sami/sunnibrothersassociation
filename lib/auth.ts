import type { NextAuthOptions } from "next-auth";
import Credentials from "next-auth/providers/credentials";
import bcrypt from "bcrypt";
import type { Role, StudentAccountStatus, TeacherStatus } from "@prisma/client";
import { getPrisma } from "@/lib/prisma";

type AppRole = "ADMIN" | "TEACHER" | "STUDENT";

function isAppRole(value: unknown): value is AppRole {
  return value === "ADMIN" || value === "TEACHER" || value === "STUDENT";
}

export const authOptions: NextAuthOptions = {
  session: { strategy: "jwt" },
  providers: [
    Credentials({
      name: "Credentials",
      credentials: {
        email: { label: "Email", type: "text" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials) {
        if (!credentials?.email || !credentials.password) return null;

        const prisma = getPrisma();
        const user = await prisma.user.findUnique({
          where: { email: credentials.email.trim().toLowerCase() },
          include: { teacherProfile: { select: { status: true } } },
        });
        if (!user || (!user.isActive && !(user.role === "STUDENT" && user.studentStatus !== "ACTIVE")) || (user.role === "TEACHER" && user.teacherProfile?.status === "INACTIVE")) return null;

        const ok = await bcrypt.compare(credentials.password, user.password);
        if (!ok) return null;

        return { id: user.id, email: user.email, name: user.name, role: user.role, sessionVersion: user.sessionVersion };
      },
    }),
  ],
  callbacks: {
    async jwt({ token, user }) {
      if (user) {
        token.id = user.id;
        token.sessionVersion = (user as { sessionVersion?: number }).sessionVersion;
        const role = (user as { role?: unknown }).role;
        if (isAppRole(role)) {
          token.role = role;
        }
      }
      if (typeof token.id !== "string") throw new Error("Invalid session");
      // Read the current account and teacher status in one database round trip.
      const [current] = await getPrisma().$queryRaw<{
        name: string | null; email: string; role: Role; isActive: boolean;
        studentStatus: StudentAccountStatus; sessionVersion: number; teacherStatus: TeacherStatus | null;
      }[]>`
        SELECT u.name, u.email, u.role, u."isActive", u."studentStatus", u."sessionVersion", t.status AS "teacherStatus"
        FROM "User" u LEFT JOIN "TeacherProfile" t ON t."userId" = u.id WHERE u.id = ${token.id}
      `;
      if (!current || (!current.isActive && !(current.role === "STUDENT" && current.studentStatus !== "ACTIVE")) || (current.role === "TEACHER" && current.teacherStatus === "INACTIVE")) throw new Error("Account unavailable");
      if (typeof token.sessionVersion !== "number" || token.sessionVersion !== current.sessionVersion) throw new Error("Session expired");
      token.role = current.role;
      token.studentStatus = current.studentStatus;
      token.name = current.name;
      token.email = current.email;
      token.isActive = current.isActive;
      token.teacherStatus = current.teacherStatus;
      return token;
    },
    async session({ session, token }) {
      if (session.user) {
        session.user.id = token.id as string;
        session.user.studentStatus = token.studentStatus;
        session.user.isActive = token.isActive === true;
        session.user.teacherProfile = token.teacherStatus ? { status: token.teacherStatus as "ACTIVE" | "INACTIVE" | "PENDING" } : null;
        if (isAppRole(token.role)) {
          session.user.role = token.role;
        }
      }
      return session;
    },
  },
};
