        const SUPABASE_URL = 'https://uvaenspzsxwwbhzdokzs.supabase.co';
        const SUPABASE_KEY = 'sb_publishable_EU4oBmQ8i0lt4ZbyheTI3A_wHxvdJi-';
        const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
        sb.auth.getSession().then(console.log);
