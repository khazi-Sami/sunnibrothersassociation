import { studentSessionScope } from "@/lib/education/tuition";
import { NextResponse } from "next/server";
import { getCurrentDatabaseUser, canTeach } from "@/lib/databaseAuth";
import { getPrisma } from "@/lib/prisma";
import { extractYouTubeVideoId, isYouTubeUrl, isValidYouTubeVideoId, normalizeYouTubeWatchUrl } from "@/lib/education/videoLinks";

export async function GET(req: Request) {
  const prisma = getPrisma();
  const user = await getCurrentDatabaseUser();

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (user.role === "TEACHER" && !canTeach(user)) return NextResponse.json({ error: "Teacher account is pending approval" }, { status: 403 });

  const where =
    user.role === "ADMIN"
      ? {}
      : user.role === "TEACHER"
        ? { class: { teacherId: user.id } }
        : { class: { ...studentSessionScope(user.id) } };

  const query = new URL(req.url).searchParams;
  const offset = Math.max(0, Math.min(100000, Number.parseInt(query.get("offset") || "0", 10) || 0));
  const limit = Math.max(1, Math.min(100, Number.parseInt(query.get("limit") || "100", 10) || 100));
  const recordings = await prisma.recording.findMany({
    where,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    ...(query.has("limit") ? { skip: offset, take: limit } : {}),
    include: {
      class: { select: { id: true, title: true, scheduledAt: true, course: { select: { id: true, title: true } } } },
      createdBy: { select: { name: true, email: true } },
      progress: { where: { studentId: user.id }, select: { completed: true } },
    },
  });

  return NextResponse.json({ recordings: recordings.map((recording) => {
    const videoId = recording.youtubeVideoId && isValidYouTubeVideoId(recording.youtubeVideoId)
      ? recording.youtubeVideoId : extractYouTubeVideoId(recording.videoUrl);
    const { progress, ...item } = recording;
    return { ...item, completed: progress[0]?.completed ?? false, youtubeVideoId: videoId, videoUrl: videoId ? normalizeYouTubeWatchUrl(videoId) : "", thumbnailUrl: null };
  }) });
}

export async function POST(req: Request) {
  const prisma = getPrisma();
  const user = await getCurrentDatabaseUser();

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (!canTeach(user)) {
    return NextResponse.json({ error: "Only teachers can upload recordings" }, { status: 403 });
  }

  const body = await req.json().catch(() => null);
  if (!body) return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });

  const classId = String(body.classId ?? "").trim();
  const title = String(body.title ?? "").trim();
  const description = String(body.description ?? "").trim() || null;
  const subject = String(body.subject ?? "").trim() || null;
  const chapter = String(body.chapter ?? "").trim() || null;
  if ((subject?.length ?? 0) > 100 || (chapter?.length ?? 0) > 100) return NextResponse.json({ error: "Subject and chapter must be at most 100 characters" }, { status: 400 });
  const videoUrl = String(body.videoUrl ?? "").trim();
  const thumbnailUrl = String(body.thumbnailUrl ?? "").trim() || null;
  const youtubeVideoId = extractYouTubeVideoId(videoUrl);

  if (!classId || !title || !videoUrl) {
    return NextResponse.json({ error: "classId, title, and videoUrl are required" }, { status: 400 });
  }

  if (/<\s*iframe/i.test(videoUrl)) {
    return NextResponse.json({ error: "Recording videoUrl must be a URL, not iframe HTML" }, { status: 400 });
  }

  if (isYouTubeUrl(videoUrl) && !youtubeVideoId) {
    return NextResponse.json({ error: "Unsupported YouTube recording URL" }, { status: 400 });
  }

  if (!youtubeVideoId) {
    return NextResponse.json({ error: "Use a valid YouTube recording URL" }, { status: 400 });
  }

  const klass = await prisma.class.findUnique({ where: { id: classId } });
  if (!klass) {
    return NextResponse.json({ error: "Class not found" }, { status: 404 });
  }

  if (user.role === "TEACHER" && klass.teacherId !== user.id) {
    return NextResponse.json({ error: "You can only add recordings to your classes" }, { status: 403 });
  }

  const recording = await prisma.recording.create({
    data: {
      classId,
      title,
      description,
      subject,
      chapter,
      videoUrl: normalizeYouTubeWatchUrl(youtubeVideoId),
      youtubeVideoId,
      thumbnailUrl,
      createdById: user.id,
    },
  });

  return NextResponse.json({ recording }, { status: 201 });
}
