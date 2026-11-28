import sanitizeHtml from 'sanitize-html';
import type { ChildDigest, Digest, Homework, Lesson } from '../core/model.js';
import { longDate, timeHM, timeRange } from '../core/time.js';

/** Modèle de présentation partagé par tous les formats : tout est déjà formaté en chaînes. */
interface LessonView {
  time: string;
  subject: string;
  teachers: string;
  rooms: string;
  status: Lesson['status'];
  statusLabel: string;
  /** Trou qui suit ce cours (pause déjeuner ou heure sans cours), sinon undefined. */
  gapAfter: GapView | undefined;
}

interface GapView {
  kind: 'lunch' | 'free';
  /** « 12:00–14:00 ». */
  time: string;
  label: string;
}

interface HomeworkView {
  subject: string;
  teachers: string;
  assignedOn: string;
  text: string;
  html: string;
}

interface ChildView {
  name: string;
  noSchool: boolean;
  holiday: string | undefined;
  hasSport: boolean;
  firstStart: string | undefined;
  lastEnd: string | undefined;
  lessons: LessonView[];
  homework: HomeworkView[];
}

export interface DigestView {
  kind: Digest['kind'];
  title: string;
  subject: string;
  targetDate: string;
  schoolDay: boolean;
  holiday: string | undefined;
  nextSchoolDay: string | undefined;
  intro: string | undefined;
  children: ChildView[];
  generatedAt: string;
}

export interface ViewOptions {
  subjectPrefix?: string;
}

const STATUS_LABEL: Record<Lesson['status'], string> = {
  scheduled: '',
  cancelled: 'Annulé',
  moved: 'Déplacé',
};

export function sanitizeTeacherHtml(html: string): string {
  return sanitizeHtml(html, {
    allowedTags: ['b', 'strong', 'i', 'em', 'u', 'br', 'p', 'div', 'ul', 'ol', 'li', 'a', 'span'],
    allowedAttributes: { a: ['href'] },
    allowedSchemes: ['http', 'https', 'mailto'],
  });
}

/** Écart minimal pour afficher un trou : exclut la récréation. */
const GAP_MIN_MS = 45 * 60_000;

/**
 * Trous d'au moins 45 min entre deux cours non annulés, indexés par la fin du cours qui les précède.
 * Le premier qui commence entre 11:00 et 14:00 est la pause déjeuner.
 */
function gaps(lessons: Lesson[]): Map<string, GapView> {
  const active = lessons.filter((l) => l.status !== 'cancelled');
  const out = new Map<string, GapView>();
  let lunchFound = false;
  for (let i = 0; i + 1 < active.length; i++) {
    const end = active[i]?.end ?? '';
    const next = active[i + 1]?.start ?? '';
    if (Date.parse(next) - Date.parse(end) < GAP_MIN_MS) continue;
    const hm = timeHM(end);
    const lunch: boolean = !lunchFound && hm >= '11:00' && hm < '14:00';
    if (lunch) lunchFound = true;
    out.set(end, {
      kind: lunch ? 'lunch' : 'free',
      time: timeRange(end, next),
      label: lunch ? 'Pause déjeuner' : 'Pas de cours',
    });
  }
  return out;
}

function lessonView(lesson: Lesson, gapsByEnd: Map<string, GapView>): LessonView {
  return {
    time: timeRange(lesson.start, lesson.end),
    subject: lesson.subject,
    teachers: lesson.teachers.join(', '),
    rooms: lesson.rooms.join(', '),
    status: lesson.status,
    statusLabel: STATUS_LABEL[lesson.status],
    gapAfter: lesson.status === 'cancelled' ? undefined : gapsByEnd.get(lesson.end),
  };
}

function homeworkView(hw: Homework): HomeworkView {
  return {
    subject: hw.subject,
    teachers: hw.teachers.join(', '),
    assignedOn: longDate(hw.assignedOn),
    text: hw.text,
    html: sanitizeTeacherHtml(hw.html),
  };
}

function childView(child: ChildDigest): ChildView {
  const gapsByEnd = gaps(child.lessons);
  return {
    name: child.name,
    noSchool: child.flags.noSchool,
    holiday: child.flags.holiday,
    hasSport: child.flags.hasSport,
    firstStart: child.flags.firstStart === undefined ? undefined : timeHM(child.flags.firstStart),
    lastEnd: child.flags.lastEnd === undefined ? undefined : timeHM(child.flags.lastEnd),
    lessons: child.lessons.map((l) => lessonView(l, gapsByEnd)),
    homework: child.homework.map(homeworkView),
  };
}

export function buildView(digest: Digest, options: ViewOptions = {}): DigestView {
  const date = longDate(digest.targetDate);
  const title = digest.kind === 'planning' ? `Planning du ${date}` : `Devoirs pour le ${date}`;
  const prefix = options.subjectPrefix === undefined ? '' : `${options.subjectPrefix} `;
  return {
    kind: digest.kind,
    title,
    subject: `${prefix}${title}`,
    targetDate: date,
    schoolDay: digest.schoolDay,
    holiday: digest.holiday,
    nextSchoolDay: digest.nextSchoolDay === undefined ? undefined : longDate(digest.nextSchoolDay),
    intro: digest.intro,
    children: digest.children.map(childView),
    generatedAt: digest.generatedAt,
  };
}
