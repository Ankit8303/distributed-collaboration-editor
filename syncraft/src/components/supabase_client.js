import { simpleAuth } from "./simple_auth";
import { localDb } from "./local_db";

export const supabase = {
  auth: simpleAuth,
  from: localDb.from,
  rpc: localDb.rpc,
  storage: localDb.storage,
  channel: localDb.channel,
  removeChannel: localDb.removeChannel,
};
