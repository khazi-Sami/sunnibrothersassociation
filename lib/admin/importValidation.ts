import type { Prisma, PrismaClient } from "@prisma/client";
import { IMPORT_CATALOG, type ImportIssue, type ImportRow, type ImportType, type ImportValidation, type PreparedRow } from "./importCatalog";
import { MAX_IMPORT_ROWS } from "./xlsx";
import { indiaDay } from "@/lib/centre/dates";

type Db = PrismaClient | Prisma.TransactionClient;
const key = (value: string) => value.trim().toLocaleLowerCase("en-US");
const cell = (row: ImportRow, field: string) => row.values[Object.keys(row.values).find(name => key(name) === key(field)) || ""]?.trim() || "";
const addIssue = (issues: ImportIssue[], rowNumber: number, field: string, message: string) => issues.push({ rowNumber, field, message });
const limitText = (value: string, maximum: number) => value.length <= maximum;
const validEmail = (value: string) => value.length <= 240 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
const validStudentNumber = (value: string) => /^[A-Za-z0-9][A-Za-z0-9._-]{1,39}$/.test(value);
const excelDate = (value: string): string | null => {
  if (!value) return null;
  let dateString = value;
  if (/^\d+(?:\.\d+)?$/.test(value)) {
    const serial = Number(value);
    if (serial < 1 || serial > 100_000) return null;
    dateString = new Date(Date.UTC(1899, 11, 30) + Math.round(serial * 86_400_000)).toISOString().slice(0, 10);
  }
  const match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(dateString);
  if (!match) return null;
  const year = Number(match[1]), month = Number(match[2]), day = Number(match[3]);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return parsed.getUTCFullYear() === year && parsed.getUTCMonth() === month - 1 && parsed.getUTCDate() === day ? parsed.toISOString().slice(0, 10) : null;
};
const dayOf = (value: Date) => value.toISOString().slice(0, 10);
const dateObject = (value: string) => new Date(`${value}T00:00:00.000Z`);
const int = (value: string) => /^\d+$/.test(value) ? Number(value) : Number.NaN;
function checkColumns(kind: ImportType, rows: ImportRow[]): ImportIssue[] {
  if (rows.length > MAX_IMPORT_ROWS) return [{ rowNumber: 1, field: "File", message: `A file may contain at most ${MAX_IMPORT_ROWS} data rows.` }];
  const headers = new Set(Object.keys(rows[0]?.values || {}).map(key));
  const missing = IMPORT_CATALOG[kind].headers.filter(header => !headers.has(key(header)));
  return missing.length ? [{ rowNumber: 1, field: "Columns", message: `Required columns are missing: ${missing.join(", ")}. Download the current template.` }] : [];
}

type IndexedUser = { id: string; email: string; name: string | null; studentNumber: string | null; role: string; isActive: boolean; studentStatus: string; teacherProfile: { status: string } | null; studentProfile: { id: string } | null };

export async function validateImport(db: Db, kind: ImportType, sourceRows: ImportRow[]): Promise<ImportValidation> {
  const issues: ImportIssue[] = [];
  const headerIssues = checkColumns(kind, sourceRows);
  if (headerIssues.length) return { validRows: [], issues: headerIssues, preview: [] };
  const validRows: PreparedRow[] = [];
  const preview: ImportValidation["preview"] = [];
  const add = (row: ImportRow, rowIssues: ImportIssue[], resolved: Record<string, unknown>, action: string, summary: string) => {
    issues.push(...rowIssues);
    if (!rowIssues.length) {
      validRows.push({ ...row, resolved });
      preview.push({ rowNumber: row.rowNumber, action, summary: summary.slice(0, 300) });
    }
  };

  if (kind === "STUDENT_DETAILS") {
    const candidateNumbers = [...new Set(sourceRows.map(row => cell(row, "Student Number")).filter(validStudentNumber))];
    const candidateEmails = [...new Set(sourceRows.map(row => cell(row, "Email").toLowerCase()).filter(validEmail))];
    const users = await db.user.findMany({
      where: { OR: [...(candidateNumbers.length ? [{ studentNumber: { in: candidateNumbers } }] : []), ...(candidateEmails.length ? [{ email: { in: candidateEmails } }] : [])] },
      select: { id: true, email: true, name: true, studentNumber: true, role: true, isActive: true, studentStatus: true, teacherProfile: { select: { status: true } }, studentProfile: { select: { id: true } } },
    }) as IndexedUser[];
    const byNumber = new Map(users.filter(user => user.studentNumber).map(user => [key(user.studentNumber!), user]));
    const byEmail = new Map(users.map(user => [key(user.email), user]));
    const seenNumbers = new Set<string>(), seenEmails = new Set<string>();
    for (const row of sourceRows) {
      const rowIssues: ImportIssue[] = [];
      const studentNumber = cell(row, "Student Number").toUpperCase();
      const name = cell(row, "Full Name");
      const email = cell(row, "Email").toLowerCase();
      if (!validStudentNumber(studentNumber)) addIssue(rowIssues, row.rowNumber, "Student Number", "Use a unique identifier containing 2–40 letters, numbers, dots, underscores, or hyphens.");
      if (name.length < 2 || !limitText(name, 120)) addIssue(rowIssues, row.rowNumber, "Full Name", "Enter a name between 2 and 120 characters.");
      if (!validEmail(email)) addIssue(rowIssues, row.rowNumber, "Email", "Enter a valid email address (up to 240 characters).");
      if (studentNumber && seenNumbers.has(key(studentNumber))) addIssue(rowIssues, row.rowNumber, "Student Number", "This identifier appears more than once in the uploaded file.");
      if (email && seenEmails.has(key(email))) addIssue(rowIssues, row.rowNumber, "Email", "This email appears more than once in the uploaded file.");
      seenNumbers.add(key(studentNumber)); seenEmails.add(key(email));
      const matchedNumber = byNumber.get(key(studentNumber));
      const matchedEmail = byEmail.get(key(email));
      const user = matchedNumber || matchedEmail;
      if (matchedNumber && matchedEmail && matchedNumber.id !== matchedEmail.id) addIssue(rowIssues, row.rowNumber, "Email", "The student number and email refer to different accounts.");
      if (user && user.role !== "STUDENT") addIssue(rowIssues, row.rowNumber, "Email", "This email belongs to a non-student account.");
      if (matchedNumber && key(matchedNumber.email) !== key(email)) addIssue(rowIssues, row.rowNumber, "Email", "The email does not match the existing student number. Resolve identity changes in Student Management.");
      if (matchedEmail?.studentNumber && key(matchedEmail.studentNumber) !== key(studentNumber)) addIssue(rowIssues, row.rowNumber, "Student Number", "This account already has a different student number.");
      const optional = ["Phone", "School / College", "Grade / Class", "City", "Guardian Name", "Guardian Phone", "Guardian Relationship", "Address", "State", "Country", "Postal Code", "Preferred Language"] as const;
      for (const field of optional) if (!limitText(cell(row, field), field === "Address" ? 240 : 160)) addIssue(rowIssues, row.rowNumber, field, "The value is too long.");
      const dobInput = cell(row, "Date of Birth"), dob = excelDate(dobInput);
      if (dobInput && (!dob || dob > indiaDay())) addIssue(rowIssues, row.rowNumber, "Date of Birth", "Use a valid past date in YYYY-MM-DD format.");
      const resolved: Record<string, string | boolean | number | null> = {
        studentId: user?.id || null, isNew: !user, studentNumber, name, email,
        phone: cell(row, "Phone") || null, schoolOrCollege: cell(row, "School / College") || null,
        gradeOrClass: cell(row, "Grade / Class") || null, city: cell(row, "City") || null,
        guardianName: cell(row, "Guardian Name") || null, guardianPhone: cell(row, "Guardian Phone") || null,
        guardianRelationship: cell(row, "Guardian Relationship") || null, address: cell(row, "Address") || null,
        state: cell(row, "State") || null, country: cell(row, "Country") || null, postalCode: cell(row, "Postal Code") || null,
        dateOfBirth: dob, preferredLanguage: cell(row, "Preferred Language") || null,
      };
      add(row, rowIssues, resolved, user ? "UPDATE STUDENT" : "CREATE PENDING STUDENT", `${studentNumber} · ${name}`);
    }
    return { validRows, issues, preview };
  }

  if (kind === "TEACHER_DETAILS") {
    const candidateEmails = [...new Set(sourceRows.map(row => cell(row, "Email").toLowerCase()).filter(validEmail))];
    const users = await db.user.findMany({ where: { email: { in: candidateEmails } }, select: { id: true, email: true, name: true, studentNumber: true, role: true, isActive: true, studentStatus: true, teacherProfile: { select: { status: true } }, studentProfile: { select: { id: true } } } }) as IndexedUser[];
    const byEmail = new Map(users.map(user => [key(user.email), user]));
    const seen = new Set<string>();
    for (const row of sourceRows) {
      const rowIssues: ImportIssue[] = [];
      const email = cell(row, "Email").toLowerCase(), name = cell(row, "Full Name");
      if (!validEmail(email)) addIssue(rowIssues, row.rowNumber, "Email", "Enter a valid email address.");
      if (name.length < 2 || !limitText(name, 120)) addIssue(rowIssues, row.rowNumber, "Full Name", "Enter a name between 2 and 120 characters.");
      if (seen.has(key(email))) addIssue(rowIssues, row.rowNumber, "Email", "This teacher email appears more than once in the uploaded file.");
      seen.add(key(email));
      const user = byEmail.get(key(email));
      if (user && user.role !== "TEACHER") addIssue(rowIssues, row.rowNumber, "Email", "This email belongs to a non-teacher account.");
      for (const field of ["Phone", "City", "Qualifications", "Teaching Experience", "Short Bio"]) if (!limitText(cell(row, field), field === "Short Bio" ? 2000 : 500)) addIssue(rowIssues, row.rowNumber, field, "The value is too long.");
      const subjects = cell(row, "Subjects").split(";").map(item => item.trim()).filter(Boolean);
      const languages = cell(row, "Languages").split(";").map(item => item.trim()).filter(Boolean);
      if (subjects.some(item => item.length > 80) || subjects.length > 30) addIssue(rowIssues, row.rowNumber, "Subjects", "Use at most 30 semicolon-separated subjects of up to 80 characters each.");
      if (languages.some(item => item.length > 80) || languages.length > 20) addIssue(rowIssues, row.rowNumber, "Languages", "Use at most 20 semicolon-separated languages of up to 80 characters each.");
      add(row, rowIssues, {
        teacherId: user?.id || null, isNew: !user, email, name,
        phone: cell(row, "Phone") || null, city: cell(row, "City") || null,
        qualifications: cell(row, "Qualifications") || null, teachingExperience: cell(row, "Teaching Experience") || null,
        subjects, languages, shortBio: cell(row, "Short Bio") || null,
      }, user ? "UPDATE TEACHER" : "CREATE PENDING TEACHER", `${name} · ${email}`);
    }
    return { validRows, issues, preview };
  }

  const years = await db.centreAcademicYear.findMany({ select: { id: true, name: true, startsOn: true, endsOn: true } });
  const grades = await db.centreGrade.findMany({ select: { id: true, name: true, sortOrder: true } });
  const yearByName = new Map(years.map(year => [key(year.name), year]));
  const gradeByName = new Map(grades.map(grade => [key(grade.name), grade]));

  if (kind === "TEACHER_ASSIGNMENTS") {
    const emails = [...new Set(sourceRows.map(row => cell(row, "Teacher Email").toLowerCase()).filter(validEmail))];
    const teachers = await db.user.findMany({ where: { email: { in: emails }, role: "TEACHER" }, select: { id: true, email: true, isActive: true, teacherProfile: { select: { status: true } } } });
    const teacherByEmail = new Map(teachers.map(teacher => [key(teacher.email), teacher]));
    const seen = new Set<string>();
    const candidates = sourceRows.map(row => ({ row, teacher: teacherByEmail.get(key(cell(row, "Teacher Email"))), year: yearByName.get(key(cell(row, "Academic Year"))), grade: gradeByName.get(key(cell(row, "Grade"))) })).filter(item => item.teacher && item.year && item.grade);
    const [existing, yearsIn, gradesIn, teachersIn] = [candidates.map(item => item.year!.id), candidates.map(item => item.grade!.id), candidates.map(item => item.teacher!.id), candidates.map(item => item.teacher!.id)];
    const assignments = yearsIn.length ? await db.centreStaffAssignment.findMany({ where: { yearId: { in: [...new Set(existing)] }, gradeId: { in: [...new Set(gradesIn)] }, teacherId: { in: [...new Set(teachersIn)] } }, select: { yearId: true, gradeId: true, teacherId: true } }) : [];
    const assignmentKeys = new Set(assignments.map(item => `${item.yearId}:${item.gradeId}:${item.teacherId}`));
    for (const row of sourceRows) {
      const rowIssues: ImportIssue[] = [];
      const email = cell(row, "Teacher Email").toLowerCase(), year = yearByName.get(key(cell(row, "Academic Year"))), grade = gradeByName.get(key(cell(row, "Grade"))), teacher = teacherByEmail.get(key(email));
      if (!validEmail(email)) addIssue(rowIssues, row.rowNumber, "Teacher Email", "Enter a valid teacher email.");
      if (!year) addIssue(rowIssues, row.rowNumber, "Academic Year", "Academic year was not found.");
      if (!grade) addIssue(rowIssues, row.rowNumber, "Grade", "Grade was not found.");
      if (!teacher) addIssue(rowIssues, row.rowNumber, "Teacher Email", "Teacher account was not found.");
      else if (!teacher.isActive || teacher.teacherProfile?.status !== "ACTIVE") addIssue(rowIssues, row.rowNumber, "Teacher Email", "Teacher account must be active before assignment.");
      const assignmentKey = year && grade && teacher ? `${year.id}:${grade.id}:${teacher.id}` : "";
      if (assignmentKey && seen.has(assignmentKey)) addIssue(rowIssues, row.rowNumber, "Teacher Email", "This assignment appears more than once in the uploaded file.");
      if (assignmentKey && assignmentKeys.has(assignmentKey)) addIssue(rowIssues, row.rowNumber, "Teacher Email", "This teacher is already assigned to the grade for the academic year.");
      if (assignmentKey) seen.add(assignmentKey);
      add(row, rowIssues, { teacherId: teacher?.id || null, yearId: year?.id || null, gradeId: grade?.id || null }, "ASSIGN TEACHER", `${email} · ${grade?.name || cell(row, "Grade")} · ${year?.name || cell(row, "Academic Year")}`);
    }
    return { validRows, issues, preview };
  }

  if (kind === "CENTRE_ENROLLMENTS" || kind === "PHYSICAL_ATTENDANCE" || kind === "FEE_STRUCTURES" || kind === "FEE_ASSIGNMENTS" || kind === "COURSE_ASSIGNMENTS") {
    const numbers = [...new Set(sourceRows.map(row => cell(row, "Student Number").toUpperCase()).filter(validStudentNumber))];
    const students = await db.user.findMany({ where: { role: "STUDENT", studentNumber: { in: numbers } }, select: { id: true, studentNumber: true, isActive: true, studentStatus: true } });
    const studentByNumber = new Map(students.map(student => [key(student.studentNumber!), student]));

    if (kind === "COURSE_ASSIGNMENTS") {
      const courseIds = [...new Set(sourceRows.map(row => cell(row, "Course ID")).filter(Boolean))];
      const courses = await db.course.findMany({ where: { id: { in: courseIds } }, select: { id: true, title: true } });
      const courseById = new Map(courses.map(course => [course.id, course]));
      const pairs = sourceRows.map(row => ({ student: studentByNumber.get(key(cell(row, "Student Number"))), courseId: cell(row, "Course ID") })).filter(item => item.student && courseById.has(item.courseId));
      const enrollments = pairs.length ? await db.enrollment.findMany({ where: { studentId: { in: [...new Set(pairs.map(item => item.student!.id))] }, courseId: { in: [...new Set(pairs.map(item => item.courseId))] } }, select: { studentId: true, courseId: true } }) : [];
      const exists = new Set(enrollments.map(item => `${item.studentId}:${item.courseId}`)), seen = new Set<string>();
      for (const row of sourceRows) {
        const rowIssues: ImportIssue[] = [];
        const number = cell(row, "Student Number").toUpperCase(), courseId = cell(row, "Course ID"), student = studentByNumber.get(key(number)), course = courseById.get(courseId);
        if (!validStudentNumber(number)) addIssue(rowIssues, row.rowNumber, "Student Number", "Enter a valid student number.");
        if (!student) addIssue(rowIssues, row.rowNumber, "Student Number", "Student was not found by this identifier.");
        else if (!student.isActive || student.studentStatus !== "ACTIVE") addIssue(rowIssues, row.rowNumber, "Student Number", "Student account must be active and approved before course assignment.");
        if (!course) addIssue(rowIssues, row.rowNumber, "Course ID", "Course was not found.");
        const pair = student && course ? `${student.id}:${course.id}` : "";
        if (pair && seen.has(pair)) addIssue(rowIssues, row.rowNumber, "Course ID", "This course assignment appears more than once in the uploaded file.");
        if (pair && exists.has(pair)) addIssue(rowIssues, row.rowNumber, "Course ID", "Student is already enrolled in this course.");
        if (pair) seen.add(pair);
        add(row, rowIssues, { studentId: student?.id || null, courseId: course?.id || null }, "ASSIGN COURSE", `${number} · ${course?.title || courseId}`);
      }
      return { validRows, issues, preview };
    }

    if (kind === "CENTRE_ENROLLMENTS") {
      const candidateYears = [...new Set(sourceRows.map(row => yearByName.get(key(cell(row, "Academic Year")))?.id).filter((value): value is string => Boolean(value)))];
      const enrollments = students.length && candidateYears.length ? await db.centreEnrollment.findMany({ where: { studentId: { in: students.map(student => student.id) }, yearId: { in: candidateYears } }, select: { id: true, studentId: true, yearId: true, gradeId: true, startsOn: true, endsOn: true } }) : [];
      const planned: Array<{ studentId: string; yearId: string; gradeId: string; from: string; to: string | null; rowNumber: number }> = [];
      const seen = new Set<string>();
      for (const row of sourceRows) {
        const rowIssues: ImportIssue[] = [];
        const number = cell(row, "Student Number").toUpperCase(), student = studentByNumber.get(key(number));
        const yearName = cell(row, "Academic Year"), year = yearByName.get(key(yearName));
        const gradeName = cell(row, "Grade"), grade = gradeByName.get(key(gradeName));
        const startsOn = excelDate(cell(row, "Starts On")), endInput = cell(row, "Ends On"), endsOn = excelDate(endInput);
        const action = (cell(row, "Action") || "ENROLL").toUpperCase();
        const admissionValue = (cell(row, "Admission") || "FALSE").toUpperCase();
        const endReason = (cell(row, "End Reason") || "").toUpperCase();
        if (!validStudentNumber(number)) addIssue(rowIssues, row.rowNumber, "Student Number", "Enter a valid student number.");
        if (!student) addIssue(rowIssues, row.rowNumber, "Student Number", "Student was not found by this identifier.");
        else if (!student.isActive || student.studentStatus !== "ACTIVE") addIssue(rowIssues, row.rowNumber, "Student Number", "Student account must be active and approved before centre enrollment.");
        if (!year) addIssue(rowIssues, row.rowNumber, "Academic Year", "Academic year was not found.");
        if (!grade) addIssue(rowIssues, row.rowNumber, "Grade", "Grade was not found.");
        if (!startsOn) addIssue(rowIssues, row.rowNumber, "Starts On", "Use a valid Excel date or YYYY-MM-DD.");
        if (endInput && !endsOn) addIssue(rowIssues, row.rowNumber, "Ends On", "Use a valid Excel date or YYYY-MM-DD.");
        if (startsOn && endsOn && endsOn <= startsOn) addIssue(rowIssues, row.rowNumber, "Ends On", "End date must be after the start date.");
        if (action !== "ENROLL" && action !== "TRANSFER") addIssue(rowIssues, row.rowNumber, "Action", "Choose ENROLL or TRANSFER.");
        if (!["TRUE", "FALSE", "YES", "NO", "1", "0", ""].includes(admissionValue)) addIssue(rowIssues, row.rowNumber, "Admission", "Use Yes/No or True/False.");
        if (endReason && !["COMPLETED", "GRADUATED", "WITHDRAWN", "TRANSFERRED"].includes(endReason)) addIssue(rowIssues, row.rowNumber, "End Reason", "Use COMPLETED, GRADUATED, WITHDRAWN, or TRANSFERRED.");
        if (endReason && !endsOn) addIssue(rowIssues, row.rowNumber, "End Reason", "An end reason requires an end date.");
        if (year && startsOn && (startsOn < dayOf(year.startsOn) || startsOn > dayOf(year.endsOn))) addIssue(rowIssues, row.rowNumber, "Starts On", "Start date must fall within the selected academic year.");
        if (year && endsOn && (endsOn < dayOf(year.startsOn) || endsOn > dayOf(year.endsOn))) addIssue(rowIssues, row.rowNumber, "Ends On", "End date must fall within the selected academic year.");
        const dateKey = student && year && startsOn ? `${student.id}:${year.id}:${startsOn}` : "";
        if (dateKey && seen.has(dateKey)) addIssue(rowIssues, row.rowNumber, "Starts On", "This student enrollment date appears more than once in the uploaded file.");
        if (dateKey && enrollments.some(item => item.studentId === student?.id && item.yearId === year?.id && dayOf(item.startsOn) === startsOn)) addIssue(rowIssues, row.rowNumber, "Starts On", "An enrollment already exists for this student and date.");
        const rowEnd = endsOn || (year ? dayOf(year.endsOn) : null);
        if (student && year && grade && startsOn) {
          const overlaps = enrollments.filter(item => item.studentId === student.id && startsOn <= (item.endsOn ? dayOf(item.endsOn) : "9999-12-31") && (rowEnd || "9999-12-31") >= dayOf(item.startsOn));
          const transferable = action === "TRANSFER" && overlaps.length === 1 && overlaps[0].yearId === year.id && !overlaps[0].endsOn && startsOn > dayOf(overlaps[0].startsOn);
          if (overlaps.length && !transferable) addIssue(rowIssues, row.rowNumber, "Action", "This enrollment overlaps an existing record. Use TRANSFER for a same-year grade change or resolve the overlap first.");
          const fileOverlap = planned.find(item => item.studentId === student.id && startsOn <= (item.to || "9999-12-31") && (rowEnd || "9999-12-31") >= item.from);
          if (fileOverlap) addIssue(rowIssues, row.rowNumber, "Starts On", `This enrollment overlaps another uploaded row (${fileOverlap.rowNumber}).`);
          if (!rowIssues.length) planned.push({ studentId: student.id, yearId: year.id, gradeId: grade.id, from: startsOn, to: endsOn, rowNumber: row.rowNumber });
        }
        if (dateKey) seen.add(dateKey);
        add(row, rowIssues, { studentId: student?.id || null, yearId: year?.id || null, gradeId: grade?.id || null, startsOn, endsOn, action, isAdmission: ["TRUE", "YES", "1"].includes(admissionValue), endReason: endReason || null }, action, `${number} · ${gradeName} · ${yearName}`);
      }
      return { validRows, issues, preview };
    }

    if (kind === "PHYSICAL_ATTENDANCE") {
      const dates = sourceRows.map(row => excelDate(cell(row, "Date"))).filter((value): value is string => Boolean(value));
      const dateSet = new Set(dates);
      const relevantEnrollments = students.length && years.length && grades.length ? await db.centreEnrollment.findMany({ where: { studentId: { in: students.map(student => student.id) }, yearId: { in: years.map(year => year.id) }, gradeId: { in: grades.map(grade => grade.id) } }, select: { id: true, studentId: true, yearId: true, gradeId: true, startsOn: true, endsOn: true, student: { select: { studentNumber: true } }, year: { select: { name: true } }, grade: { select: { name: true } } } }) : [];
      const relevant = relevantEnrollments.filter(enrollment => !enrollment.endsOn || dateSet.size && dates.some(day => day >= dayOf(enrollment.startsOn) && day <= dayOf(enrollment.endsOn!)));
      const attendance = relevant.length && dates.length ? await db.centreStudentAttendance.findMany({ where: { enrollmentId: { in: relevant.map(item => item.id) }, day: { in: [...new Set(dates)].map(dateObject) } }, select: { enrollmentId: true, day: true } }) : [];
      const existing = new Set(attendance.map(item => `${item.enrollmentId}:${dayOf(item.day)}`));
      const seen = new Set<string>();
      for (const row of sourceRows) {
        const rowIssues: ImportIssue[] = [];
        const number = cell(row, "Student Number").toUpperCase(), student = studentByNumber.get(key(number));
        const yearName = cell(row, "Academic Year"), year = yearByName.get(key(yearName));
        const gradeName = cell(row, "Grade"), grade = gradeByName.get(key(gradeName));
        const dateValue = excelDate(cell(row, "Date")), status = cell(row, "Status").toUpperCase(), remarks = cell(row, "Remarks");
        if (!validStudentNumber(number)) addIssue(rowIssues, row.rowNumber, "Student Number", "Enter a valid student number.");
        if (!student) addIssue(rowIssues, row.rowNumber, "Student Number", "Student was not found by this identifier.");
        if (!year) addIssue(rowIssues, row.rowNumber, "Academic Year", "Academic year was not found.");
        if (!grade) addIssue(rowIssues, row.rowNumber, "Grade", "Grade was not found.");
        if (!dateValue) addIssue(rowIssues, row.rowNumber, "Date", "Use a valid Excel date or YYYY-MM-DD.");
        else if (dateValue > indiaDay()) addIssue(rowIssues, row.rowNumber, "Date", "Physical attendance cannot be dated in the future.");
        if (!["PRESENT", "ABSENT", "LATE", "EXCUSED", "UNMARKED"].includes(status)) addIssue(rowIssues, row.rowNumber, "Status", "Choose PRESENT, ABSENT, LATE, EXCUSED, or UNMARKED.");
        if (!limitText(remarks, 500)) addIssue(rowIssues, row.rowNumber, "Remarks", "Remarks may be at most 500 characters.");
        const enrollment = student && year && grade && dateValue ? relevantEnrollments.find(item => item.studentId === student.id && item.yearId === year.id && item.gradeId === grade.id && dayOf(item.startsOn) <= dateValue && (!item.endsOn || dayOf(item.endsOn) >= dateValue)) : undefined;
        if (student && year && grade && dateValue && !enrollment) addIssue(rowIssues, row.rowNumber, "Grade", "No matching centre enrollment exists for this student, grade, academic year, and date.");
        const attendanceKey = enrollment && dateValue ? `${enrollment.id}:${dateValue}` : "";
        if (attendanceKey && seen.has(attendanceKey)) addIssue(rowIssues, row.rowNumber, "Date", "This attendance record appears more than once in the file.");
        if (attendanceKey && existing.has(attendanceKey)) addIssue(rowIssues, row.rowNumber, "Date", "Attendance already exists for this enrollment and date. Existing records are never overwritten.");
        if (attendanceKey) seen.add(attendanceKey);
        add(row, rowIssues, { enrollmentId: enrollment?.id || null, yearId: year?.id || null, gradeId: grade?.id || null, date: dateValue, status, remarks: remarks || null }, "IMPORT ATTENDANCE", `${number} · ${gradeName} · ${dateValue}`);
      }
      return { validRows, issues, preview };
    }

    if (kind === "FEE_STRUCTURES") {
      const rowsWithNames = sourceRows.map(row => ({ row, year: yearByName.get(key(cell(row, "Academic Year"))), grade: gradeByName.get(key(cell(row, "Grade"))) })).filter(item => item.year && item.grade);
      const plans = rowsWithNames.length ? await db.centreFeePlan.findMany({ where: { OR: rowsWithNames.map(item => ({ yearId: item.year!.id, gradeId: item.grade!.id })) }, include: { installments: { select: { id: true, label: true, sortOrder: true, amount: true, dueOn: true } } } }) : [];
      const planByPair = new Map(plans.map(plan => [`${plan.yearId}:${plan.gradeId}`, plan]));
      const seenLabels = new Set<string>(), seenOrders = new Set<string>(), groupName = new Map<string, string>();
      const nextOrder = new Map<string, number>();
      for (const plan of plans) nextOrder.set(`${plan.yearId}:${plan.gradeId}`, Math.max(0, ...plan.installments.map(installment => installment.sortOrder)) + 1);
      for (const row of sourceRows) {
        const rowIssues: ImportIssue[] = [];
        const yearName = cell(row, "Academic Year"), year = yearByName.get(key(yearName));
        const gradeName = cell(row, "Grade"), grade = gradeByName.get(key(gradeName));
        const planName = cell(row, "Plan Name"), installment = cell(row, "Installment");
        const dueOn = excelDate(cell(row, "Due Date")), amount = int(cell(row, "Amount (INR)")), requestedOrder = int(cell(row, "Sort Order"));
        if (!year) addIssue(rowIssues, row.rowNumber, "Academic Year", "Academic year was not found.");
        if (!grade) addIssue(rowIssues, row.rowNumber, "Grade", "Grade was not found.");
        if (!limitText(planName, 120) || planName.length < 2) addIssue(rowIssues, row.rowNumber, "Plan Name", "Enter a plan name between 2 and 120 characters.");
        if (!limitText(installment, 120) || installment.length < 2) addIssue(rowIssues, row.rowNumber, "Installment", "Enter an installment label between 2 and 120 characters.");
        if (!dueOn) addIssue(rowIssues, row.rowNumber, "Due Date", "Use a valid Excel date or YYYY-MM-DD.");
        if (year && dueOn && (dueOn < dayOf(year.startsOn) || dueOn > dayOf(year.endsOn))) addIssue(rowIssues, row.rowNumber, "Due Date", "Due date must fall within the academic year.");
        if (!Number.isInteger(amount) || amount <= 0 || amount > 10_000_000) addIssue(rowIssues, row.rowNumber, "Amount (INR)", "Enter a whole-rupee amount from 1 to 10,000,000.");
        if (!Number.isInteger(requestedOrder) || requestedOrder < 1 || requestedOrder > 24) addIssue(rowIssues, row.rowNumber, "Sort Order", "Enter an installment order from 1 to 24.");
        const pair = year && grade ? `${year.id}:${grade.id}` : "";
        const plan = pair ? planByPair.get(pair) : undefined;
        if (plan && plan.name !== planName) addIssue(rowIssues, row.rowNumber, "Plan Name", `A fee plan named “${plan.name}” already exists for this year and grade.`);
        if (pair && groupName.has(pair) && groupName.get(pair) !== planName) addIssue(rowIssues, row.rowNumber, "Plan Name", "A single year and grade can have only one fee plan.");
        if (pair) groupName.set(pair, planName);
        const installmentKey = pair ? `${pair}:${key(installment)}` : "";
        const orderKey = pair ? `${pair}:${requestedOrder}` : "";
        if (installmentKey && seenLabels.has(installmentKey)) addIssue(rowIssues, row.rowNumber, "Installment", "This installment label appears more than once in the uploaded file.");
        if (orderKey && seenOrders.has(orderKey)) addIssue(rowIssues, row.rowNumber, "Sort Order", "This sort order appears more than once for the year and grade.");
        if (installmentKey && plan?.installments.some(existing => key(existing.label) === key(installment))) addIssue(rowIssues, row.rowNumber, "Installment", "This installment already exists and cannot be overwritten.");
        if (orderKey && plan?.installments.some(existing => existing.sortOrder === requestedOrder)) addIssue(rowIssues, row.rowNumber, "Sort Order", "This sort order is already in use by the fee plan.");
        if (installmentKey) seenLabels.add(installmentKey);
        if (orderKey) seenOrders.add(orderKey);
        add(row, rowIssues, { yearId: year?.id || null, gradeId: grade?.id || null, planName, installment, dueOn, amount: Number.isFinite(amount) ? amount : null, sortOrder: Number.isFinite(requestedOrder) ? requestedOrder : (pair ? nextOrder.get(pair) || 1 : 1) }, "ADD FEE INSTALLMENT", `${gradeName} · ${yearName} · ${installment}`);
      }
      return { validRows, issues, preview };
    }

    if (kind === "FEE_ASSIGNMENTS") {
      const candidatePairs = sourceRows.map(row => ({ student: studentByNumber.get(key(cell(row, "Student Number").toUpperCase())), year: yearByName.get(key(cell(row, "Academic Year"))), grade: gradeByName.get(key(cell(row, "Grade"))) })).filter(item => item.student && item.year && item.grade);
      const enrollments = candidatePairs.length ? await db.centreEnrollment.findMany({ where: { OR: candidatePairs.map(item => ({ studentId: item.student!.id, yearId: item.year!.id, gradeId: item.grade!.id })) }, select: { id: true, studentId: true, yearId: true, gradeId: true } }) : [];
      const plans = candidatePairs.length ? await db.centreFeePlan.findMany({ where: { OR: candidatePairs.map(item => ({ yearId: item.year!.id, gradeId: item.grade!.id })) }, include: { installments: { select: { id: true, label: true } } } }) : [];
      const enrollmentFor = new Map<string, typeof enrollments>();
      for (const enrollment of enrollments) {
        const enrollmentKey = `${enrollment.studentId}:${enrollment.yearId}:${enrollment.gradeId}`;
        const matches = enrollmentFor.get(enrollmentKey) || [];
        matches.push(enrollment);
        enrollmentFor.set(enrollmentKey, matches);
      }
      const installmentFor = new Map<string, { id: string; planId: string }>();
      for (const plan of plans) for (const installment of plan.installments) installmentFor.set(`${plan.yearId}:${plan.gradeId}:${key(installment.label)}`, { id: installment.id, planId: plan.id });
      const selectedEnrollments = enrollments.map(item => item.id);
      const selectedInstallments = [...new Set([...installmentFor.values()].map(item => item.id))];
      const assigned = selectedEnrollments.length && selectedInstallments.length ? await db.centreFeeAssignment.findMany({ where: { enrollmentId: { in: selectedEnrollments }, installmentId: { in: selectedInstallments } }, select: { enrollmentId: true, installmentId: true } }) : [];
      const existing = new Set(assigned.map(item => `${item.enrollmentId}:${item.installmentId}`)), seen = new Set<string>();
      for (const row of sourceRows) {
        const rowIssues: ImportIssue[] = [];
        const number = cell(row, "Student Number").toUpperCase(), student = studentByNumber.get(key(number));
        const yearName = cell(row, "Academic Year"), year = yearByName.get(key(yearName));
        const gradeName = cell(row, "Grade"), grade = gradeByName.get(key(gradeName));
        const installmentName = cell(row, "Installment");
        const matchingEnrollments = student && year && grade ? enrollmentFor.get(`${student.id}:${year.id}:${grade.id}`) || [] : [];
        const enrollment = matchingEnrollments.length === 1 ? matchingEnrollments[0] : undefined;
        const installment = year && grade ? installmentFor.get(`${year.id}:${grade.id}:${key(installmentName)}`) : undefined;
        if (!validStudentNumber(number)) addIssue(rowIssues, row.rowNumber, "Student Number", "Enter a valid student number.");
        if (!student) addIssue(rowIssues, row.rowNumber, "Student Number", "Student was not found by this identifier.");
        if (!year) addIssue(rowIssues, row.rowNumber, "Academic Year", "Academic year was not found.");
        if (!grade) addIssue(rowIssues, row.rowNumber, "Grade", "Grade was not found.");
        if (!enrollment) addIssue(rowIssues, row.rowNumber, "Grade", matchingEnrollments.length > 1 ? "More than one enrollment matches this student, year, and grade. Resolve the enrollment in Student Management first." : "No centre enrollment matches this student, year, and grade.");
        if (!installment) addIssue(rowIssues, row.rowNumber, "Installment", "Installment was not found in the selected year and grade fee plan.");
        const assignmentKey = enrollment && installment ? `${enrollment.id}:${installment.id}` : "";
        if (assignmentKey && seen.has(assignmentKey)) addIssue(rowIssues, row.rowNumber, "Installment", "This fee assignment appears more than once in the uploaded file.");
        if (assignmentKey && existing.has(assignmentKey)) addIssue(rowIssues, row.rowNumber, "Installment", "This fee assignment already exists and will not be duplicated.");
        if (assignmentKey) seen.add(assignmentKey);
        add(row, rowIssues, { enrollmentId: enrollment?.id || null, installmentId: installment?.id || null }, "ASSIGN FEE", `${number} · ${installmentName} · ${yearName}`);
      }
      return { validRows, issues, preview };
    }
  }
  return { validRows, issues, preview };
}
