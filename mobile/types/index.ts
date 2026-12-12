export type UserRole = 'student' | 'teacher' | 'admin';

export type LiveSessionStatus = 'scheduled' | 'live' | 'ended';

export type EnrollmentStatus = 'pending' | 'active' | 'refunded' | 'failed';

export type StageRole = 'teacher' | 'speaker' | 'viewer';

export interface Profile {
  id: string;
  full_name: string;
  email: string;
  phone: string | null;
  avatar_url: string | null;
  role: UserRole;
  created_at: string;
}

export interface Course {
  id: string;
  title: string;
  description: string | null;
  thumbnail_url: string | null;
  price: number;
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
  scheduled_at: string;
  status: LiveSessionStatus;
  recording_url: string | null;
  course?: Pick<Course, 'id' | 'title' | 'thumbnail_url'> | null;
}

export interface RecordedLesson {
  id: string;
  course_id: string;
  title: string;
  video_storage_path: string;
  duration: number;
  pdf_notes_url: string | null;
  order_index: number;
  created_at: string;
}

export interface CurriculumPreviewItem {
  id: string;
  title: string;
  duration: number;
  order_index: number;
}

export interface PollOption {
  id: string;
  label: string;
}

export interface SessionPoll {
  id: string;
  session_id: string;
  question: string;
  options_json: PollOption[];
  correct_option: string | null;
  is_active: boolean;
}
