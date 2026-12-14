import { supabaseAdmin } from '../config/supabase.js';

/**
 * Checks whether a teacher is assigned to a course as either the primary
 * instructor (`courses.teacher_id`) or a subject faculty member (`course_teachers`).
 */
export const isTeacherAssignedToCourse = async (
  userId: string,
  courseId: string,
): Promise<boolean> => {
  const [{ data: course }, { data: coTeacher }] = await Promise.all([
    supabaseAdmin
      .from('courses')
      .select('teacher_id')
      .eq('id', courseId)
      .maybeSingle<{ teacher_id: string }>(),
    supabaseAdmin
      .from('course_teachers')
      .select('id')
      .eq('course_id', courseId)
      .eq('teacher_id', userId)
      .maybeSingle<{ id: string }>(),
  ]);

  return Boolean(course?.teacher_id === userId || coTeacher?.id);
};
