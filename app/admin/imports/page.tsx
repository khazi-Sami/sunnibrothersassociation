import { requireRole } from "@/lib/roleAccess";
import { getPrisma } from "@/lib/prisma";
import ImportsWorkspace from "./workspace";

export default async function AdminImportsPage() {
  await requireRole("ADMIN");
  const db = getPrisma();
  const [history, years, grades, courses] = await Promise.all([
    db.adminImportBatch.findMany({ orderBy: { createdAt: "desc" }, take: 50, select: { id: true, kind: true, filename: true, status: true, totalRows: true, validRows: true, errorRows: true, committedRows: true, createdAt: true, committedAt: true } }),
    db.centreAcademicYear.findMany({ orderBy: { startsOn: "desc" }, select: { id: true, name: true, startsOn: true, endsOn: true } }),
    db.centreGrade.findMany({ orderBy: { sortOrder: "asc" }, select: { id: true, name: true, sortOrder: true } }),
    db.course.findMany({ orderBy: { title: "asc" }, select: { id: true, title: true } }),
  ]);
  return <ImportsWorkspace initial={{
    history: history.map(batch => ({ ...batch, createdAt: batch.createdAt.toISOString(), committedAt: batch.committedAt?.toISOString() || null })),
    years: years.map(year => ({ ...year, startsOn: year.startsOn.toISOString().slice(0, 10), endsOn: year.endsOn.toISOString().slice(0, 10) })),
    grades, courses,
  }} />;
}
