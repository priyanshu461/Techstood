export type UserRole = 'student' | 'teacher' | 'admin';

export type LiveSessionStatus = 'scheduled' | 'live' | 'ended';

export type StreamProvider = 'livekit' | 'youtube';

export type VideoProvider = 'supabase' | 'youtube';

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
  validity_days?: number | null;
  teacher_id: string;
  is_published: boolean;
  created_at: string;
}

export interface Enrollment {
  id: string;
  user_id: string;
  course_id: string;
  payment_id: string | null;
  status: EnrollmentStatus;
  coupon_code: string | null;
  paid_amount: number | null;
  enrolled_at: string;
  expires_at?: string | null;
}

export interface LiveSession {
  id: string;
  course_id: string;
  title: string;
  livekit_room_name: string | null;
  stream_provider: StreamProvider;
  youtube_video_id: string | null;
  scheduled_at: string;
  status: LiveSessionStatus;
  recording_url: string | null;
}

export interface RecordedLesson {
  id: string;
  course_id: string;
  title: string;
  subject: string;
  chapter: string;
  video_storage_path: string;
  video_provider: VideoProvider;
  youtube_video_id: string | null;
  is_free_demo: boolean;
  duration: number;
  pdf_notes_url: string | null;
  order_index: number;
  created_at: string;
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
