export const IMPORT_TYPES = [
  "STUDENT_DETAILS",
  "CENTRE_ENROLLMENTS",
  "TEACHER_DETAILS",
  "TEACHER_ASSIGNMENTS",
  "PHYSICAL_ATTENDANCE",
  "FEE_STRUCTURES",
  "FEE_ASSIGNMENTS",
  "COURSE_ASSIGNMENTS",
] as const;

export type ImportType = typeof IMPORT_TYPES[number];
export type ImportRow = { rowNumber: number; values: Record<string, string> };
export type ImportIssue = { rowNumber: number; field: string; message: string };
export type PreparedRow = ImportRow & { resolved: Record<string, unknown> };
export type ImportValidation = { validRows: PreparedRow[]; issues: ImportIssue[]; preview: Array<{ rowNumber: number; action: string; summary: string }> };

export const IMPORT_CATALOG: Record<ImportType, { label: string; worksheet: string; description: string; headers: string[] }> = {
  STUDENT_DETAILS: {
    label: "Student details and guardians", worksheet: "Student Details",
    description: "Match students by their unique Student Number. New student accounts remain pending approval and receive a private random password that is never shown or emailed.",
    headers: ["Student Number", "Full Name", "Email", "Phone", "School / College", "Grade / Class", "City", "Guardian Name", "Guardian Phone", "Guardian Relationship", "Address", "State", "Country", "Postal Code", "Date of Birth", "Preferred Language"],
  },
  CENTRE_ENROLLMENTS: {
    label: "Student enrollment and grade assignments", worksheet: "Enrollments",
    description: "Use ENROLL for new enrollment records or TRANSFER to close one overlapping grade record and open the new grade. Academic-year bounds are enforced.",
    headers: ["Student Number", "Academic Year", "Grade", "Starts On", "Ends On", "Action", "Admission", "End Reason"],
  },
  TEACHER_DETAILS: {
    label: "Teacher details", worksheet: "Teacher Details",
    description: "Teachers are matched by email. New teachers are created with a pending profile and cannot teach until an administrator activates them.",
    headers: ["Email", "Full Name", "Phone", "City", "Qualifications", "Teaching Experience", "Subjects", "Languages", "Short Bio"],
  },
  TEACHER_ASSIGNMENTS: {
    label: "Teacher grade assignments", worksheet: "Teacher Assignments",
    description: "Assignments require an existing active teacher profile, academic year, and grade.",
    headers: ["Teacher Email", "Academic Year", "Grade"],
  },
  PHYSICAL_ATTENDANCE: {
    label: "Historical physical attendance", worksheet: "Physical Attendance",
    description: "Attendance is matched to the student’s centre enrollment for that date. Existing records are never overwritten.",
    headers: ["Student Number", "Academic Year", "Grade", "Date", "Status", "Remarks"],
  },
  FEE_STRUCTURES: {
    label: "Fee structures and installments", worksheet: "Fee Structures",
    description: "Creates a new fee plan or adds new installments to the existing plan. Existing installment amounts and due dates are never overwritten.",
    headers: ["Academic Year", "Grade", "Plan Name", "Installment", "Sort Order", "Due Date", "Amount (INR)"],
  },
  FEE_ASSIGNMENTS: {
    label: "Student fee installment assignments", worksheet: "Fee Assignments",
    description: "Creates assignments from an existing year, grade, enrollment, and installment. Duplicate assignments are rejected. Payments are not imported.",
    headers: ["Student Number", "Academic Year", "Grade", "Installment"],
  },
  COURSE_ASSIGNMENTS: {
    label: "Bulk course assignments", worksheet: "Course Assignments",
    description: "Assigns an active student to an existing course using its Course ID. Duplicate course enrollments are rejected.",
    headers: ["Student Number", "Course ID"],
  },
};

export function isImportType(value: string): value is ImportType {
  return (IMPORT_TYPES as readonly string[]).includes(value);
}
