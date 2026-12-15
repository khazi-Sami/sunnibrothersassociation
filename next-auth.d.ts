import { DefaultSession } from "next-auth";
import "next-auth/jwt";

declare module "next-auth" {
  interface Session {
    user: DefaultSession["user"] & {
      id: string;
      isActive: boolean;
      teacherProfile: { status: "ACTIVE" | "INACTIVE" | "PENDING" } | null;
      studentStatus?: "PENDING_APPROVAL" | "ACTIVE" | "REJECTED" | "SUSPENDED";
      role: "ADMIN" | "TEACHER" | "STUDENT";
    };
  }

  interface User {
    id: string;
    role: "ADMIN" | "TEACHER" | "STUDENT";
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    id?: string;
    sessionVersion?: number;
    isActive?: boolean;
    teacherStatus?: string | null;
    studentStatus?: "PENDING_APPROVAL" | "ACTIVE" | "REJECTED" | "SUSPENDED";
    role?: "ADMIN" | "TEACHER" | "STUDENT";
  }
}
