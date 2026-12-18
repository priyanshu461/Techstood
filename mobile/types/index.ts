export type UserRole = 'student' | 'teacher' | 'admin';

export type LiveSessionStatus = 'scheduled' | 'live' | 'ended';

export type StreamProvider = 'livekit' | 'youtube';

export type VideoProvider = 'supabase' | 'youtube';

export type EnrollmentStatus = 'pending' | 'active' | 'refunded' | 'failed';

export type StageRole = 'teacher' | 'speaker' | 'viewer';

export type NotificationType =
  | 'live_started'
  | 'new_lecture'
  | 'batch_assigned'
  | 'announcement'
  | 'doubt_answered'
  | 'mock_test';

export interface Profile {
  id: string;
  full_name: string;
  email: string;
  phone: string | null;
  avatar_url: string | null;
  role: UserRole;
  created_at: string;
}

export interface CourseTeacher {
  id: string;
  course_id: string;
  teacher_id: string;
  subject_name: string;
  created_at: string;
  teacher?: Pick<Profile, 'id' | 'full_name' | 'email' | 'avatar_url'> | null;
}

export interface Course {
  id: string;
  title: string;
  description: string | null;
  thumbnail_url: string | null;
  price: number;
  validity_days?: number | null;
  subjects_json?: Array<{
    id?: string;
    name: string;
    topics?: string[];
    teacherId?: string | null;
    teacherName?: string | null;
  }> | null;
  teacher_id: string;
  is_published: boolean;
  created_at: string;
  teacher?: Pick<Profile, 'id' | 'full_name' | 'avatar_url'> | null;
}

export interface LiveSession {
  id: string;
  course_id: string;
  title: string;
  livekit_room_name: string | null;
  stream_provider?: StreamProvider;
  youtube_video_id?: string | null;
  subject_name?: string | null;
  assigned_teacher_id?: string | null;
  scheduled_at: string;
  status: LiveSessionStatus;
  recording_url: string | null;
  course?: Pick<Course, 'id' | 'title' | 'thumbnail_url'> | null;
}

export interface RecordedLesson {
  id: string;
  course_id: string;
  title: string;
  subject?: string;
  chapter?: string;
  video_storage_path: string;
  video_provider?: VideoProvider;
  youtube_video_id?: string | null;
  is_free_demo?: boolean;
  duration: number;
  pdf_notes_url: string | null;
  order_index: number;
  created_at: string;
}

export interface CurriculumPreviewItem {
  id: string;
  title: string;
  subject?: string;
  chapter?: string;
  duration: number;
  order_index: number;
  is_free_demo?: boolean;
  video_provider?: VideoProvider;
  has_pdf?: boolean;
}

export interface PollOption {
  id: string;
  label: string;
  label_hi?: string;
}

export interface SessionPoll {
  id: string;
  session_id: string;
  question: string;
  options_json: PollOption[];
  correct_option: string | null;
  is_active: boolean;
}

export interface NotificationItem {
  id: string;
  user_id: string | null;
  course_id: string | null;
  title: string;
  message: string;
  type: NotificationType;
  is_read: boolean;
  created_at: string;
}

export interface SessionAttendance {
  id: string;
  session_id: string;
  course_id: string;
  user_id: string;
  role: UserRole;
  joined_at: string;
  last_seen_at: string;
  left_at: string | null;
  duration_seconds: number;
  status: 'present' | 'left';
  user?: Pick<Profile, 'full_name' | 'email' | 'role'> | null;
}

export type MockTestCategory = 'topic' | 'chapter' | 'sectional' | 'full';

export interface MockTest {
  id: string;
  course_id: string;
  title: string;
  description: string | null;
  duration_minutes: number;
  positive_marks: number;
  negative_marks: number;
  category?: MockTestCategory | null;
  subjects_json?: string[] | null;
  is_featured?: boolean | null;
  is_published: boolean;
  created_by: string | null;
  created_at: string;
}

export interface MockQuestion {
  id: string;
  test_id: string;
  question_text: string;
  options_json: PollOption[];
  correct_option: string;
  explanation: string | null;
  section_name?: string | null;
  question_text_hi?: string | null;
  options_hi_json?: PollOption[] | null;
  explanation_hi?: string | null;
  difficulty?: 'easy' | 'medium' | 'hard' | null;
  key_concept?: string | null;
  order_index: number;
}

export interface MockAttempt {
  id: string;
  test_id: string;
  user_id: string;
  answers_json: Record<string, string>;
  score: number;
  accuracy: number;
  time_taken_seconds: number;
  analytics_json?: Record<string, unknown> | null;
  submitted_at: string;
}

export interface CourseDoubt {
  id: string;
  course_id: string;
  lesson_id: string | null;
  user_id: string;
  question_text: string;
  image_url: string | null;
  answer_text: string | null;
  answered_by: string | null;
  status: 'open' | 'resolved';
  created_at: string;
  student?: Pick<Profile, 'full_name' | 'email'> | null;
  responder?: Pick<Profile, 'full_name'> | null;
}

export interface CourseAnnouncement {
  id: string;
  course_id: string;
  author_id: string;
  title: string;
  body: string;
  created_at: string;
  author?: Pick<Profile, 'full_name' | 'role'> | null;
}

export interface Coupon {
  id: string;
  code: string;
  discount_percent: number;
  max_discount_amount: number;
  max_uses: number;
  used_count: number;
  is_active: boolean;
  expires_at: string | null;
  created_at: string;
}

export interface HomeBanner {
  id: string;
  title: string;
  subtitle: string | null;
  image_url: string;
  badge_text: string | null;
  course_id: string | null;
  action_url: string | null;
  order_index: number;
  is_active: boolean;
  created_at: string;
}

export interface AppSettings {
  id: string;
  platform_name: string;
  tagline: string | null;
  support_email: string | null;
  whatsapp_url: string | null;
  telegram_url: string | null;
  youtube_url: string | null;
  instagram_url: string | null;
  website_url: string | null;
  android_apk_url: string | null;
  privacy_policy: string;
  terms_of_service: string;
  updated_at: string;
}
