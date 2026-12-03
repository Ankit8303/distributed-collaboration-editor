import { createClient } from "@supabase/supabase-js";
import { createHybridClient } from "./hybrid_db";

const supabaseUrl = process.env.REACT_APP_SUPABASE_URL;
const supabaseAnonKey = process.env.REACT_APP_SUPABASE_ANON_KEY;

const remoteClient =
  supabaseUrl && supabaseAnonKey && process.env.NODE_ENV !== "test"
    ? createClient(supabaseUrl, supabaseAnonKey)
    : null;

export const supabase = createHybridClient(remoteClient);
