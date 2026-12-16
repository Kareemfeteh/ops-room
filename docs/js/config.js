// الإعدادات. لو سبت supabaseUrl فاضي، الموقع بيشتغل في وضع التجربة (بيانات وهمية في المتصفح).
// بعد ما تعمل مشروع Supabase: حط الـ Project URL والـ anon public key من Project Settings > API.
// الـ anon key آمن يتحط هنا: الحماية في الداتابيز نفسها (RLS). ماتحطش service_role key هنا أبداً.
export const CONFIG = {
  supabaseUrl: '',
  supabaseAnonKey: '',
  companyName: 'غرفة العمليات',
};
