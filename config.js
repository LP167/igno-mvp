// Supabase 공개(anon) 키. 테이블 직접 접근은 RLS로 막혀 있고 RPC 함수만 호출 가능.
window.IGNO_CONFIG = {
  supabaseUrl: "__SUPABASE_URL__",
  supabaseAnonKey: "__SUPABASE_ANON_KEY__",
  scenarioVersion: "q1-20min-v1"
};
