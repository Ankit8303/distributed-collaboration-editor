import { createClient } from "@supabase/supabase-js";
import { localDb } from "./local_db";

const supabaseUrl = process.env.REACT_APP_SUPABASE_URL;
const supabaseAnonKey = process.env.REACT_APP_SUPABASE_ANON_KEY;

const realtimeClient =
  supabaseUrl && supabaseAnonKey
    ? createClient(supabaseUrl, supabaseAnonKey)
    : null;

export const supabase = {
  from: localDb.from,
  rpc: localDb.rpc,
  storage: localDb.storage,
  channel(name, options) {
    if (realtimeClient && options?.config?.broadcast) {
      return realtimeClient.channel(name, options);
    }
    return localDb.channel(name, options);
  },
  removeChannel(channel) {
    if (channel?._isLocalChannel || !realtimeClient) {
      return localDb.removeChannel(channel);
    }
    return realtimeClient.removeChannel(channel);
  },
};
