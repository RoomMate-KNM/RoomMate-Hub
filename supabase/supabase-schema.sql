-- ============================================================================
-- ROOMMATE HUB - SUPABASE POSTGRESQL SCHEMA (USERS + ROOMS + RLS LOCKDOWN)
-- Cách chạy: Mở Supabase Dashboard -> SQL Editor -> New Query -> Dán & bấm Run
-- ============================================================================

-- 1. Bảng lưu tài khoản người dùng (mật khẩu chỉ lưu SHA-256 + salt, không lưu mật khẩu thô)
CREATE TABLE IF NOT EXISTS public.rm_users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  phone TEXT NOT NULL UNIQUE,
  email TEXT,
  email_verified BOOLEAN NOT NULL DEFAULT FALSE,
  room_code TEXT NOT NULL DEFAULT '',
  password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_login_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_rm_users_phone ON public.rm_users (phone);
CREATE UNIQUE INDEX IF NOT EXISTS idx_rm_users_email_unique
  ON public.rm_users (LOWER(email))
  WHERE email IS NOT NULL AND email <> '';

-- 2. Bảng lưu dữ liệu phòng đa thiết bị (hỗ trợ JSONB lớn + version chống ghi đè)
CREATE TABLE IF NOT EXISTS public.rm_rooms (
  room_code TEXT PRIMARY KEY,
  room_name TEXT NOT NULL DEFAULT 'Phòng của tôi',
  payment_due_day INTEGER NOT NULL DEFAULT 5,
  version INTEGER NOT NULL DEFAULT 1,
  members JSONB NOT NULL DEFAULT '[]'::jsonb,
  room_state JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_by TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_rm_rooms_updated_at ON public.rm_rooms (updated_at DESC);

-- 3. Tự động cập nhật thời điểm updated_at mỗi khi phòng có thay đổi
CREATE OR REPLACE FUNCTION public.rm_touch_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_rm_rooms_updated_at ON public.rm_rooms;
CREATE TRIGGER trg_rm_rooms_updated_at
  BEFORE UPDATE ON public.rm_rooms
  FOR EACH ROW
  EXECUTE FUNCTION public.rm_touch_updated_at();

-- 4. Bật Row Level Security (RLS) & khóa toàn bộ truy cập công khai từ trình duyệt (anon)
-- Chỉ Google Apps Script dùng service_role key (lưu trong Script Properties) mới được đọc/ghi
ALTER TABLE public.rm_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rm_rooms ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.rm_users FROM anon, authenticated;
REVOKE ALL ON TABLE public.rm_rooms FROM anon, authenticated;

GRANT USAGE ON SCHEMA public TO service_role;
GRANT ALL ON TABLE public.rm_users, public.rm_rooms TO service_role;
